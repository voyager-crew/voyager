import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accountIsolationService } from '@/core/services/AccountIsolationService';
import { getHighlightBucketStorageKey } from '@/core/services/highlightAnnotationData';
import type {
  HighlightAccountScope,
  HighlightCreateInput,
  HighlightRecordV1,
} from '@/core/types/highlight';

import { migrateOptionalHighlightSetting } from '../backgroundSettings';
import { handleHighlightRuntimeMessage, isHighlightCloudSyncRequested } from '../highlightMessages';

const storage = vi.hoisted(() => ({ items: {} as Record<string, unknown> }));
vi.mock('@/core/services/HighlightAnnotationService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/core/services/HighlightAnnotationService')>();
  let counter = 0;
  return {
    ...actual,
    highlightAnnotationService: new actual.HighlightAnnotationService({
      storage: {
        async get(keys) {
          if (keys === null) return structuredClone(storage.items);
          const requested = typeof keys === 'string' ? [keys] : keys;
          return Object.fromEntries(
            requested
              .filter((key) => key in storage.items)
              .map((key) => [key, structuredClone(storage.items[key])]),
          );
        },
        async set(items) {
          Object.assign(storage.items, structuredClone(items));
        },
        async remove(keys) {
          for (const key of typeof keys === 'string' ? [keys] : keys) delete storage.items[key];
        },
      },
      now: () => 1000 + counter,
      randomUUID: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    }),
  };
});

const accountA: HighlightAccountScope = {
  platform: 'gemini',
  accountKey: 'email:a@example.com',
  accountId: 1,
  routeUserId: '0',
};
const accountB: HighlightAccountScope = {
  ...accountA,
  accountKey: 'email:b@example.com',
  accountId: 2,
  routeUserId: '1',
};
const conversationId = 'gemini:conv:abc';
const input: HighlightCreateInput = {
  conversationId,
  conversationUrl: 'https://gemini.google.com/u/0/app/abc',
  turnId: 'turn-1',
  role: 'assistant',
  anchor: {
    quote: { exact: 'Remember this passage', prefix: '', suffix: '' },
    position: { start: 0, end: 21 },
    sourceTextHash: 'source-hash',
  },
  note: 'Private account note',
};
const contentSender: chrome.runtime.MessageSender = {
  id: 'test-extension-id',
  tab: { id: 7, url: input.conversationUrl } as chrome.tabs.Tab,
};
const popupSender: chrome.runtime.MessageSender = {
  id: 'test-extension-id',
  url: 'chrome-extension://test-extension-id/popup.html',
};

beforeEach(() => {
  storage.items = {};
  (
    chrome.tabs.query as unknown as Mock<
      (query: chrome.tabs.QueryInfo) => Promise<chrome.tabs.Tab[]>
    >
  ).mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

async function create(scope: HighlightAccountScope): Promise<HighlightRecordV1> {
  const response = await handleHighlightRuntimeMessage(
    {
      type: 'gv.highlight.create',
      payload: {
        scope,
        input: {
          ...input,
          conversationUrl:
            scope.platform === 'aistudio'
              ? 'https://aistudio.google.com/prompts/abc'
              : input.conversationUrl,
        },
      },
    },
    contentSender,
  );
  expect(response?.ok).toBe(true);
  return response?.record as HighlightRecordV1;
}

async function list(scope: HighlightAccountScope, includeDeleted = false) {
  return handleHighlightRuntimeMessage(
    { type: 'gv.highlight.list', payload: { scope, conversationId, includeDeleted } },
    contentSender,
  );
}

describe('highlight runtime operations', () => {
  it('keeps Gemini deletion tombstones in the originating account without deleting another account', async () => {
    const first = await create(accountA);
    const second = await create(accountB);
    expect(await list(accountA)).toMatchObject({ records: [{ id: first.id }] });
    expect(await list(accountB)).toMatchObject({ records: [{ id: second.id }] });

    expect(
      await handleHighlightRuntimeMessage(
        { type: 'gv.highlight.delete', payload: { scope: accountA, conversationId, id: first.id } },
        contentSender,
      ),
    ).toMatchObject({ ok: true, removed: true, tombstone: true });
    expect(await list(accountA)).toEqual({ ok: true, records: [] });
    expect(await list(accountA, true)).toMatchObject({
      records: [{ id: first.id, deletedAt: expect.any(Number) }],
    });
    expect(await list(accountB)).toMatchObject({ records: [{ id: second.id, note: input.note }] });
  });

  it('hard deletes AI Studio annotations, which do not participate in Drive sync', async () => {
    const scope: HighlightAccountScope = { ...accountA, platform: 'aistudio' };
    const added = await create(scope);
    expect(
      await handleHighlightRuntimeMessage(
        { type: 'gv.highlight.delete', payload: { scope, conversationId, id: added.id } },
        contentSender,
      ),
    ).toEqual({ ok: true, removed: true, tombstone: false });
    expect(await list(scope, true)).toEqual({ ok: true, records: [] });
  });

  it('refuses stored-scope and global operations from a content tab without changing data', async () => {
    const added = await create(accountA);
    const before = structuredClone(storage.items);
    for (const type of ['updateStored', 'deleteStored', 'listAll', 'clearAllAccounts']) {
      expect(
        await handleHighlightRuntimeMessage(
          {
            type: `gv.highlight.${type}`,
            payload: { ...added, patch: { note: 'Wrong note' } },
          },
          contentSender,
        ),
      ).toMatchObject({ ok: false, code: 'INVALID_SCOPE' });
    }
    expect(storage.items).toEqual(before);
    expect(
      await handleHighlightRuntimeMessage(
        { type: 'gv.highlight.updateStored', payload: { ...added, patch: { note: 'Updated' } } },
        popupSender,
      ),
    ).toMatchObject({ ok: true, record: { note: 'Updated' } });
  });

  it('resolves the requested page route before falling back to the sender tab', async () => {
    const resolve = vi
      .spyOn(accountIsolationService, 'resolveAccountScope')
      .mockResolvedValue({ ...accountB, emailHash: null });
    const pageUrl = 'https://gemini.google.com/u/1/app/abc';
    const response = await handleHighlightRuntimeMessage(
      { type: 'gv.highlight.create', payload: { input, pageUrl } },
      contentSender,
    );
    expect(resolve).toHaveBeenCalledWith({ pageUrl });
    expect(response).toMatchObject({ ok: true });
    expect(storage.items[getHighlightBucketStorageKey(accountA, conversationId)]).toBeUndefined();
    expect(storage.items[getHighlightBucketStorageKey(accountB, conversationId)]).toBeDefined();
  });

  it('publishes the persisted mutation to supported tabs and waits for notifications before responding', async () => {
    let release!: () => void;
    const sent = new Promise<void>((resolve) => {
      release = resolve;
    });
    (
      chrome.tabs.query as unknown as Mock<
        (query: chrome.tabs.QueryInfo) => Promise<chrome.tabs.Tab[]>
      >
    ).mockResolvedValue([
      { id: 7, url: input.conversationUrl },
      { id: 8, url: 'https://aistudio.google.cn/prompts/abc' },
      { id: 9, url: 'https://chatgpt.com/c/abc' },
    ] as chrome.tabs.Tab[]);
    const messages: unknown[] = [];
    vi.mocked(chrome.tabs.sendMessage).mockImplementation((_id, message) => {
      expect(storage.items[getHighlightBucketStorageKey(accountA, conversationId)]).toBeDefined();
      messages.push(message);
      return sent;
    });
    let settled = false;
    const operation = create(accountA).then(() => {
      settled = true;
    });
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    expect(settled).toBe(false);
    expect(messages).toEqual([
      expect.objectContaining({
        type: 'gv.highlight.changed',
        payload: expect.objectContaining({ conversationId }),
      }),
      expect.objectContaining({
        type: 'gv.highlight.changed',
        payload: expect.objectContaining({ conversationId }),
      }),
    ]);
    release();
    await operation;
    expect(settled).toBe(true);
  });
});

describe('ChatGPT highlights', () => {
  const personal: HighlightAccountScope = {
    platform: 'chatgpt',
    accountKey: `chatgpt:${'a'.repeat(64)}`,
    accountId: 0,
    routeUserId: null,
  };
  const team: HighlightAccountScope = { ...personal, accountKey: `chatgpt:${'b'.repeat(64)}` };
  const chatInput: HighlightCreateInput = {
    ...input,
    conversationId: 'chatgpt:conv:abc',
    conversationUrl: 'https://chatgpt.com/c/abc',
  };
  const chatSender: chrome.runtime.MessageSender = {
    id: 'test-extension-id',
    tab: { id: 9, url: chatInput.conversationUrl } as chrome.tabs.Tab,
  };
  const send = (type: string, payload: unknown, sender = chatSender) =>
    handleHighlightRuntimeMessage({ type, payload }, sender)!;
  const quotes = (response: Record<string, unknown>) =>
    (response.records as HighlightRecordV1[]).map(({ note }) => note);

  async function seed(): Promise<void> {
    for (const [scope, note] of [
      [personal, 'Personal note'],
      [team, 'Team note'],
    ] as const) {
      const response = await send('gv.highlight.create', { scope, input: { ...chatInput, note } });
      expect(response).toMatchObject({ ok: true, record: { accountHash: scope.accountKey } });
    }
  }

  it('lists, exports and clears one account without touching the other', async () => {
    await seed();
    expect(quotes(await send('gv.highlight.list', { scope: personal }))).toEqual(['Personal note']);
    const exported = await send('gv.highlight.export', { scope: personal, format: 'json' });
    expect(exported.data).toContain('Personal note');
    expect(exported.data).not.toContain('Team note');
    // Another account cannot take the exported file in.
    expect(await send('gv.highlight.import', { scope: team, data: exported.data })).toMatchObject({
      ok: false,
      code: 'ACCOUNT_MISMATCH',
    });
    await send('gv.highlight.clearAll', { scope: personal });
    expect(quotes(await send('gv.highlight.list', { scope: personal }))).toEqual([]);
    expect(quotes(await send('gv.highlight.list', { scope: team }))).toEqual(['Team note']);
  });

  it.each([
    ['no scope', undefined],
    ['the unscoped default account', { ...personal, accountKey: 'default' }],
    ['an empty account', { ...personal, accountKey: '' }],
  ])('refuses every request with %s', async (_name, scope) => {
    for (const type of ['list', 'create', 'export', 'clearAll', 'import']) {
      const response = await send(`gv.highlight.${type}`, { scope, input: chatInput, data: '{}' });
      expect(response).toMatchObject({ ok: false, code: 'INVALID_SCOPE' });
    }
    expect(storage.items).toEqual({});
  });

  it('keeps Gemini and ChatGPT pages out of each other', async () => {
    await seed();
    await create(accountA);
    for (const [scope, sender] of [
      [personal, contentSender],
      [accountA, chatSender],
    ] as const) {
      expect(await send('gv.highlight.list', { scope }, sender)).toMatchObject({
        ok: false,
        code: 'INVALID_SCOPE',
      });
    }
  });

  it('rejects a record whose link opens another chat', async () => {
    for (const conversationUrl of [
      'https://chatgpt.com/c/other',
      'https://chatgpt.com/',
      'https://gemini.google.com/app/abc',
    ]) {
      expect(
        await send('gv.highlight.create', {
          scope: personal,
          input: { ...chatInput, conversationUrl },
        }),
      ).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    }
  });

  it('never asks for cloud sync, even when it is requested explicitly', async () => {
    expect(await isHighlightCloudSyncRequested('chatgpt', true)).toBe(false);
  });

  it('tells only ChatGPT tabs about a change', async () => {
    (
      chrome.tabs.query as unknown as Mock<
        (query: chrome.tabs.QueryInfo) => Promise<chrome.tabs.Tab[]>
      >
    ).mockResolvedValue([
      { id: 7, url: input.conversationUrl },
      { id: 9, url: chatInput.conversationUrl },
    ] as chrome.tabs.Tab[]);
    const told: number[] = [];
    vi.mocked(chrome.tabs.sendMessage).mockImplementation(async (id) => void told.push(id));
    await send('gv.highlight.create', { scope: personal, input: chatInput });
    expect(told).toEqual([9]);
  });

  it('leaves an unset Gemini highlight switch off for someone with only ChatGPT highlights', async () => {
    await seed();
    vi.mocked(chrome.storage.sync.get).mockImplementation((async () => ({})) as never);
    const set = vi.mocked(chrome.storage.sync.set).mockResolvedValue(undefined as never);
    await migrateOptionalHighlightSetting();
    expect(set).toHaveBeenCalledWith({ gvHighlightEnabled: false });
  });
});

import { afterEach, expect, it, vi } from 'vitest';

import { chatGptAccountKey } from '@/core/chatgpt/accountScope';
import { accountIsolationService } from '@/core/services/AccountIsolationService';
import { StarredMessagesService } from '@/features/savedLibrary/StarredMessagesService';
import { makeRecord } from '@/pages/content/highlight/__tests__/fixtures';
import { loadTranslations } from '@/utils/translations';

import { createSavedLibraryView } from '../savedLibraryView';

const en = await loadTranslations('en');

vi.mock('webextension-polyfill', () => ({ default: chrome }));

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('keeps a starred row after a failed removal and allows retry', async () => {
  vi.spyOn(StarredMessagesService, 'getAllStarredMessagesSorted').mockResolvedValue([
    {
      conversationId: 'gemini:conv:saved',
      conversationUrl: 'https://gemini.google.com/app/saved',
      turnId: 's-aaaaaaaaaaaaaaaa',
      content: 'Saved answer',
      starredAt: 100,
    },
  ]);
  vi.spyOn(accountIsolationService, 'resolveAccountScope').mockResolvedValue({
    accountKey: 'opaque-account',
    accountId: 1,
    routeUserId: '1',
    emailHash: null,
  });
  vi.mocked(chrome.runtime.sendMessage).mockImplementation((() =>
    Promise.resolve({ ok: true, records: [] })) as typeof chrome.runtime.sendMessage);
  const remove = vi
    .spyOn(StarredMessagesService, 'removeStarredMessage')
    .mockRejectedValueOnce(new Error('Storage unavailable'))
    .mockResolvedValue(undefined);
  const list = document.createElement('div');
  const notice = document.createElement('p');
  document.body.append(list, notice);
  const view = createSavedLibraryView({
    list,
    t: (key) => en[key],
    getQuery: () => '',
    isActive: () => true,
    setNotice: (text, kind) => {
      notice.textContent = text;
      notice.dataset.kind = kind;
    },
    beforeRender: () => {},
    onBack: () => {},
    rememberView: async () => {},
    onNavigated: () => {},
    highlightPlatform: 'gemini',
  });
  await view.load();
  const button = list.querySelector<HTMLButtonElement>('.gv-pm-starred-remove')!;

  button.click();
  await vi.waitFor(() => {
    expect(notice.textContent).toBe(en.starredDeleteFailed);
    expect(notice.dataset.kind).toBe('err');
  });
  expect(list.textContent).toContain('Saved answer');
  expect(button.isConnected).toBe(true);

  button.click();
  await vi.waitFor(() => expect(list.textContent).not.toContain('Saved answer'));
  expect(notice.textContent).toBe(en.pm_deleted);
  expect(notice.dataset.kind).toBe('ok');
  expect(remove).toHaveBeenCalledWith('gemini:conv:saved', 's-aaaaaaaaaaaaaaaa');
});

it('keeps a highlight row and reports highlight removal failure when the request throws', async () => {
  vi.spyOn(StarredMessagesService, 'getAllStarredMessagesSorted').mockResolvedValue([]);
  vi.spyOn(accountIsolationService, 'resolveAccountScope').mockResolvedValue({
    accountKey: 'opaque-account',
    accountId: 1,
    routeUserId: '1',
    emailHash: null,
  });
  const highlight = makeRecord({
    quote: { exact: 'Highlighted answer', prefix: '', suffix: '' },
    position: { start: 0, end: 18 },
    sourceTextHash: 'text-hash',
  });
  vi.mocked(chrome.runtime.sendMessage).mockImplementation((async (message: { type: string }) => {
    if (message.type === 'gv.highlight.list') return { ok: true, records: [highlight] };
    throw new Error('Highlight storage unavailable');
  }) as typeof chrome.runtime.sendMessage);
  const list = document.createElement('div');
  const notice = document.createElement('p');
  document.body.append(list, notice);
  const view = createSavedLibraryView({
    list,
    t: (key) => en[key],
    getQuery: () => '',
    isActive: () => true,
    setNotice: (text, kind) => {
      notice.textContent = text;
      notice.dataset.kind = kind;
    },
    beforeRender: () => {},
    onBack: () => {},
    rememberView: async () => {},
    onNavigated: () => {},
    highlightPlatform: 'gemini',
  });
  await view.load();
  const button = list.querySelector<HTMLButtonElement>('.gv-pm-starred-remove')!;
  button.click();
  await vi.waitFor(() => expect(notice.textContent).toBe(en.highlightDeleteFailed));
  expect(notice.dataset.kind).toBe('err');
  expect(list.textContent).toContain('Highlighted answer');
  expect(button.isConnected).toBe(true);
});

it("drops one ChatGPT account's highlights at once when the page names another", async () => {
  const root = document.documentElement;
  root.setAttribute('data-theme-user-id', 'user');
  root.setAttribute('data-theme-account-id', 'personal');
  vi.spyOn(StarredMessagesService, 'getAllStarredMessagesSorted').mockResolvedValue([]);
  const personal = await chatGptAccountKey(['user', 'personal']);
  const record = makeRecord(
    {
      quote: { exact: 'Private passage', prefix: '', suffix: '' },
      position: { start: 0, end: 15 },
      sourceTextHash: 'hash',
    },
    {
      platform: 'chatgpt',
      accountHash: personal,
      conversationId: 'chatgpt:conv:one',
      conversationUrl: 'https://chatgpt.com/c/one',
    },
  );
  const asked: string[] = [];
  vi.mocked(chrome.runtime.sendMessage).mockImplementation(((message: {
    payload: { scope: { accountKey: string } };
  }) => {
    const { accountKey } = message.payload.scope;
    asked.push(accountKey);
    return Promise.resolve({ ok: true, records: accountKey === personal ? [record] : [] });
  }) as typeof chrome.runtime.sendMessage);
  const list = document.createElement('div');
  document.body.append(list);
  const view = createSavedLibraryView({
    list,
    t: (key) => en[key],
    getQuery: () => '',
    isActive: () => true,
    setNotice: () => {},
    beforeRender: () => {},
    onBack: () => {},
    rememberView: async () => {},
    onNavigated: () => {},
    highlightPlatform: 'chatgpt',
  });
  try {
    await view.load();
    expect(list.textContent).toContain('Private passage');
    root.setAttribute('data-theme-account-id', 'team');
    await Promise.resolve();
    expect(list.textContent).not.toContain('Private passage');
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1]).not.toBe(personal);
    root.removeAttribute('data-theme-account-id');
    await vi.waitFor(() => expect(list.textContent).toContain(en.savedLibraryEmpty));
    // Without an account there is nothing to ask for.
    expect(asked).toHaveLength(2);
  } finally {
    view.destroy();
    root.removeAttribute('data-theme-user-id');
    root.removeAttribute('data-theme-account-id');
  }
});

it('does not draw saved items into the shared list once the view was left', async () => {
  let finish!: (stars: []) => void;
  vi.spyOn(StarredMessagesService, 'getAllStarredMessagesSorted').mockReturnValue(
    new Promise((resolve) => (finish = resolve)),
  );
  const list = document.createElement('div');
  document.body.append(list);
  let active = true;
  const view = createSavedLibraryView({
    list,
    t: (key) => en[key],
    getQuery: () => '',
    isActive: () => active,
    setNotice: () => {},
    beforeRender: () => {},
    onBack: () => {},
    rememberView: async () => {},
    onNavigated: () => {},
    highlightPlatform: 'chatgpt',
  });
  const loading = view.load();
  active = false;
  view.setActive(false);
  list.textContent = 'Prompts';
  finish([]);
  await loading;
  expect(list.textContent).toBe('Prompts');
  view.destroy();
});

it('does not redraw the list when a removal finishes after the view was left', async () => {
  const saved = (turnId: string, content: string) => ({
    conversationId: 'gemini:conv:saved',
    conversationUrl: 'https://gemini.google.com/app/saved',
    turnId,
    content,
    starredAt: 100,
  });
  vi.spyOn(StarredMessagesService, 'getAllStarredMessagesSorted').mockResolvedValue([
    saved('s-aaaaaaaaaaaaaaaa', 'First'),
    saved('s-bbbbbbbbbbbbbbbb', 'Second'),
  ]);
  vi.mocked(chrome.runtime.sendMessage).mockImplementation((() =>
    Promise.resolve({ ok: true, records: [] })) as typeof chrome.runtime.sendMessage);
  let finish!: () => void;
  const removal = new Promise<void>((resolve) => (finish = resolve));
  vi.spyOn(StarredMessagesService, 'removeStarredMessage').mockReturnValue(removal);
  const list = document.createElement('div');
  document.body.append(list);
  let active = true;
  const view = createSavedLibraryView({
    list,
    t: (key) => en[key],
    getQuery: () => '',
    isActive: () => active,
    setNotice: () => {},
    beforeRender: () => {},
    onBack: () => {},
    rememberView: async () => {},
    onNavigated: () => {},
    highlightPlatform: 'chatgpt',
  });
  await view.load();
  list.querySelector<HTMLButtonElement>('.gv-pm-starred-remove')!.click();
  active = false;
  view.setActive(false);
  list.textContent = 'Prompts';
  finish();
  await new Promise((resolve) => setTimeout(resolve));
  expect(list.textContent).toBe('Prompts');
  view.destroy();
});

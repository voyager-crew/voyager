// @vitest-environment-options { "url": "https://gemini.google.com/app/abc" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { geminiAdapter } from '@/features/plugins/sites/adapters/gemini';

import { FolderStore } from '../../folder/FolderStore';
import type { IFolderStorageAdapter } from '../../folder/storage/FolderStorageAdapter';
import { resolveStoredHighlightTurnId } from '../../highlight/dom';
import { activateGeminiTimeline } from '../../timeline/pluginHandler';
import { TimestampService } from '../TimestampService';
import {
  startHistoryTimestampPageService,
  whenHistoryTimestampsReady,
} from '../historyTimestampPageService';
import { historyTimestampStore } from '../historyTimestamps';
import { timestampAccountSuffix } from '../messageTimestampIdentity';

const CID = 'c_26dfc929fd75fe3d';
const NATIVE_ID = '26dfc929fd75fe3d';
const SERVER_TURN_ID = 's-000000006a4c13f1';
const TURN_TIME = 1_783_370_737_262;

function captureBody(): string {
  const turn = [
    [CID, 'r_000000006a4c13f1'],
    [CID, 'r_a23872877afd8022', 'rc_27a9438ecdf0a13d'],
    [['first question', null, null, null, [[]]], 2, null, 1, '56fdd199312815e2'],
    [[['rc_b2d1629d6a044d8a', ['answer'], null]]],
    [1_783_370_737, 261_574_000],
  ];
  const rows = JSON.stringify([
    ['wrb.fr', 'hNvQHb', JSON.stringify([[turn], null, null, null]), null, null, null, 'generic'],
  ]);
  return `)]}'\n\n${rows.length}\n${rows}\n`;
}

let captureSequence = 0;
function postCapture(meta: Record<string, unknown> = {}): void {
  const event = new MessageEvent('message', {
    data: {
      source: 'gv-history-observer',
      type: 'capture',
      payload: { id: `service-capture:${++captureSequence}`, body: captureBody(), ...meta },
    },
    origin: window.location.origin,
  });
  Object.defineProperty(event, 'source', { value: window });
  window.dispatchEvent(event);
}

function observerCommands(postMessage: { mock: { calls: unknown[][] } }) {
  return postMessage.mock.calls
    .map(([message]) => message as { source?: string; type?: string; payload?: unknown })
    .filter((message) => message?.source === 'gv-history-observer-cmd');
}

function createFolderStore(): FolderStore {
  const adapter: IFolderStorageAdapter = {
    init: vi.fn(async () => {}),
    loadData: vi.fn(async () => null),
    saveData: vi.fn(async () => true),
    removeData: vi.fn(async () => {}),
    getBackendName: () => 'test-memory',
  };
  return new FolderStore(
    {
      getContext: () => ({ sidebar: null, sortMode: 'manual', enabled: true }),
      onChange: vi.fn(),
      onArchive: vi.fn(),
      onRecovery: vi.fn(),
    },
    adapter,
  );
}

describe('history timestamp page service', () => {
  let stopService: (() => void) | null = null;
  let postMessage: { mock: { calls: unknown[][] }; mockClear(): void };

  beforeEach(() => {
    history.replaceState({}, '', `/app/${NATIVE_ID}`);
    (chrome.storage.local.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});
    vi.mocked(chrome.storage.local.set).mockClear().mockResolvedValue(undefined);
    postMessage = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
  });

  afterEach(() => {
    stopService?.();
    stopService = null;
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('requires the page service for shared data while history still runs without a timeline', async () => {
    await expect(whenHistoryTimestampsReady()).resolves.toBe(true);
    await expect(whenHistoryTimestampsReady(undefined, { requirePageService: true })).resolves.toBe(
      false,
    );
    expect(observerCommands(postMessage)).toEqual([]);
    stopService = startHistoryTimestampPageService();
    await expect(whenHistoryTimestampsReady(undefined, { requirePageService: true })).resolves.toBe(
      true,
    );

    expect(observerCommands(postMessage)).toContainEqual(
      expect.objectContaining({ type: 'configure', payload: { enabled: true } }),
    );
    postCapture();
    expect(historyTimestampStore.resolveCanonicalTurnId(NATIVE_ID, 'u-0')).toBe(SERVER_TURN_ID);
  });

  it('acks a previous slot’s delayed response and replay without storing its aliases', async () => {
    history.replaceState({}, '', '/u/0/app/first');
    stopService = startHistoryTimestampPageService();
    await whenHistoryTimestampsReady();
    history.pushState({}, '', '/u/1/app/second');
    const rpc = '/_/BardChatUi/data/batchexecute?rpcids=hNvQHb';
    const stale = [
      { id: 'legacy', url: location.origin + '/u/0' + rpc },
      { id: 'relative', url: '/u/0' + rpc },
      { id: 'unqualified', url: rpc, slot: '0' },
      { id: 'explicit', url: rpc + '&authuser=0' },
      { id: 'unknown', url: rpc, slot: null },
      { id: 'ambiguous-legacy', url: rpc },
      { id: 'missing-origin' },
      { id: 'foreign', url: 'https://example.org' + rpc },
    ];
    for (const capture of stale) postCapture(capture);
    postCapture(stale[0]);
    await whenHistoryTimestampsReady();
    expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(false);
    expect(historyTimestampStore.getTurns(NATIVE_ID)).toBeNull();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    expect(observerCommands(postMessage).filter(({ type }) => type === 'ack')).toHaveLength(
      stale.length + 1,
    );

    // A matching RPC path can still prove the slot for an old observer.
    postCapture({ id: 'legacy-compatible', url: '/u/1' + rpc });
    await Promise.resolve();
    expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(true);
    // The route proves the response belongs on screen, not who owns the device cache.
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    document.body.innerHTML = '<button data-email="confirmed@example.org"></button>';
    await historyTimestampStore.refreshAccount();
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      [StorageKeys.GV_TURN_IDENTITY_CACHE + timestampAccountSuffix()]: expect.any(Object),
    });
  });

  it.each([null, '0'])(
    'retains only live history when the first account control mounts after a capture (slot %s)',
    async (slot) => {
      history.replaceState({}, '', (slot ? '/u/' + slot : '') + '/app/' + NATIVE_ID);
      const key = () => StorageKeys.GV_TURN_IDENTITY_CACHE + timestampAccountSuffix();
      const initialKey = key();
      // Seeing the same order live still proves its origin, even if a slot hit was available.
      vi.mocked(chrome.storage.local.get).mockImplementationOnce(async () => ({
        [initialKey]: {
          version: 1,
          conversations: {
            [CID]: { turnIds: [SERVER_TURN_ID], updatedAt: 1 },
            c_slot_only: { turnIds: ['s-11111111'], updatedAt: 2 },
          },
        },
      }));
      stopService = startHistoryTimestampPageService();
      await whenHistoryTimestampsReady();
      expect(historyTimestampStore.hasTurnIdentityMap('slot_only')).toBe(true);
      const capture = { id: 'early', slot, startedAt: 0 };
      postCapture(capture);
      const revision = historyTimestampStore.getRevision(NATIVE_ID);
      expect(revision).toBeGreaterThan(0);
      expect(observerCommands(postMessage)).toContainEqual(
        expect.objectContaining({ type: 'ack', payload: { id: 'early' } }),
      );
      document.body.innerHTML = '<header><button data-email="first@example.org"></button></header>';
      const verifiedKey = key();
      expect(verifiedKey).not.toBe(initialKey);
      const saved = { turnIds: ['s-22222222'], updatedAt: 3 };
      vi.mocked(chrome.storage.local.get).mockImplementationOnce(async () => ({
        [verifiedKey]: {
          version: 1,
          conversations: {
            c_verified: saved,
            [CID]: { turnIds: ['s-33333333'], updatedAt: Date.now() },
          },
        },
      }));
      await Promise.resolve();
      await whenHistoryTimestampsReady();
      expect(historyTimestampStore.getTurns(NATIVE_ID)).toMatchObject([
        { turnId: SERVER_TURN_ID, timestampMs: TURN_TIME },
      ]);
      expect(historyTimestampStore.getLegacyTurnId(NATIVE_ID, SERVER_TURN_ID)).toBe('u-0');
      expect(historyTimestampStore.hasTurnIdentityMap('slot_only')).toBe(false);
      expect(historyTimestampStore.resolveCanonicalTurnId('verified', 'u-0')).toBe('s-22222222');
      expect(chrome.storage.local.set).toHaveBeenLastCalledWith({
        [verifiedKey]: {
          version: 1,
          conversations: {
            c_verified: saved,
            [CID]: { turnIds: [SERVER_TURN_ID], updatedAt: expect.any(Number) },
          },
        },
      });
      postCapture(capture);
      expect(historyTimestampStore.getRevision(NATIVE_ID)).toBe(revision);
    },
  );

  it('leaves a pending slot read behind on first proof and redirects waiting readers', async () => {
    const old = Promise.withResolvers<Record<string, unknown>>();
    vi.mocked(chrome.storage.local.get).mockImplementationOnce(() => old.promise);
    stopService = startHistoryTimestampPageService();
    const pending = whenHistoryTimestampsReady();
    const controller = new AbortController();
    const cancelled = whenHistoryTimestampsReady(controller.signal);
    postCapture({ slot: null, startedAt: 0 });
    document.body.innerHTML = '<button data-email="first@example.org"></button>';
    await Promise.resolve();
    controller.abort();
    expect(await cancelled).toBe(false);
    expect(await pending).toBe(true);
    const verifiedKey = StorageKeys.GV_TURN_IDENTITY_CACHE + timestampAccountSuffix();
    old.resolve({
      [StorageKeys.GV_TURN_IDENTITY_CACHE]: {
        version: 1,
        conversations: { c_late: { turnIds: ['s-44444444'], updatedAt: 3 } },
      },
    });
    await Promise.resolve();
    expect(historyTimestampStore.hasTurnIdentityMap('late')).toBe(false);
    expect(historyTimestampStore.resolveCanonicalTurnId(NATIVE_ID, 'u-0')).toBe(SERVER_TURN_ID);
    expect(chrome.storage.local.set).toHaveBeenCalledExactlyOnceWith({
      [verifiedKey]: expect.objectContaining({ version: 1 }),
    });
    expect(observerCommands(postMessage).filter(({ type }) => type === 'flush')).toHaveLength(1);
  });

  it('keeps live aliases without overwriting a verified cache that failed to load', async () => {
    stopService = startHistoryTimestampPageService();
    await whenHistoryTimestampsReady();
    postCapture({ slot: null, startedAt: 0 });
    await Promise.resolve();
    vi.mocked(chrome.storage.local.set).mockClear();
    vi.mocked(chrome.storage.local.get).mockImplementationOnce(async () => {
      throw new Error('storage unavailable');
    });
    document.body.innerHTML = '<button data-email="first@example.org"></button>';
    await Promise.resolve();
    expect(await whenHistoryTimestampsReady()).toBe(true);
    expect(historyTimestampStore.getLegacyTurnId(NATIVE_ID, SERVER_TURN_ID)).toBe('u-0');
    expect(historyTimestampStore.getLatestTurnTimestamp(NATIVE_ID)).toBe(TURN_TIME);
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it('does not promote a capture from the gap between verified accounts', async () => {
    document.body.innerHTML = '<button data-email="a@example.org"></button>';
    stopService = startHistoryTimestampPageService();
    await whenHistoryTimestampsReady();
    document.body.replaceChildren();
    await Promise.resolve();
    const gap = { slot: null, startedAt: performance.now() };
    postCapture({ id: 'gap', ...gap });
    await Promise.resolve();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    document.body.innerHTML = '<button data-email="b@example.org"></button>';
    await Promise.resolve();
    await whenHistoryTimestampsReady();
    expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(false);
    postCapture({ id: 'late', ...gap });
    expect(historyTimestampStore.getTurns(NATIVE_ID)).toBeNull();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    postCapture({ slot: null, startedAt: performance.now() });
    expect(historyTimestampStore.getLatestTurnTimestamp(NATIVE_ID)).toBe(TURN_TIME);
  });

  it('rejects a conflicting authuser without a slot on the page, even with a matching null slot', async () => {
    stopService = startHistoryTimestampPageService();
    await whenHistoryTimestampsReady();
    const url = '/_/BardChatUi/data/batchexecute?rpcids=hNvQHb&authuser=';
    postCapture({ url: url + '1', slot: null, startedAt: 0 });
    postCapture({ url: url + '2' });
    expect(historyTimestampStore.getTurns(NATIVE_ID)).toBeNull();
    expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(false);
    postCapture({ url: url + '0', slot: null, startedAt: 0 });
    expect(historyTimestampStore.getLatestTurnTimestamp(NATIVE_ID)).toBe(TURN_TIME);
  });

  it('rejects a delayed response from an earlier visit after a round trip between slots', async () => {
    history.replaceState({}, '', '/u/0/app/first');
    stopService = startHistoryTimestampPageService();
    await whenHistoryTimestampsReady();
    for (const slot of ['1', '0']) {
      history.pushState({}, '', '/u/' + slot + '/app/other');
      await historyTimestampStore.refreshAccount();
    }
    postCapture({ slot: '0', startedAt: 0 });
    expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(false);
    postCapture({ slot: '0', startedAt: performance.now() });
    expect(historyTimestampStore.getLatestTurnTimestamp(NATIVE_ID)).toBe(TURN_TIME);
    document.body.innerHTML = '<button data-email="returned@example.org"></button>';
    await historyTimestampStore.refreshAccount();
    expect(historyTimestampStore.getLatestTurnTimestamp(NATIVE_ID)).toBe(TURN_TIME);
    expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(true);
  });

  it('detects late account controls and same-slot replacements without watching streamed text', async () => {
    history.replaceState({}, '', '/u/0/app/first');
    stopService = startHistoryTimestampPageService();
    await whenHistoryTimestampsReady();
    const changed = vi.fn();
    const stopAccount = historyTimestampStore.onAccountChange(changed);
    try {
      const refresh = vi.spyOn(historyTimestampStore, 'refreshAccount');
      const message = document.createElement('model-response');
      document.body.append(message);
      message.innerHTML = '<p>ordinary answer</p>';
      await Promise.resolve();
      expect(refresh).not.toHaveBeenCalled();
      message.innerHTML = '<p data-email="other@example.com">missing control</p>';
      await Promise.resolve();
      expect(changed).not.toHaveBeenCalled();
      const header = document.createElement('header');
      header.innerHTML = '<button data-email="first@example.org"></button>';
      document.body.append(header);
      await Promise.resolve();
      expect(changed).toHaveBeenCalledTimes(1);
      postCapture({ id: 'initial', slot: '0', startedAt: 0 });
      expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(true);
      header.innerHTML = '<button aria-label="Account second@example.org"></button>';
      await Promise.resolve();
      expect(changed).toHaveBeenCalledTimes(2);
      postCapture({ id: 'initial', slot: '0' });
      postCapture({ id: 'late', slot: '0', startedAt: 0 });
      postCapture({ id: 'legacy-same-slot', url: '/u/0/_/BardChatUi/data/batchexecute' });
      expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(false);
      postCapture({ id: 'fresh', slot: '0', startedAt: performance.now() });
      expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(true);
      header.remove();
      await Promise.resolve();
      expect(changed).toHaveBeenCalledTimes(3);
      expect(historyTimestampStore.hasTurnIdentityMap(NATIVE_ID)).toBe(false);
    } finally {
      stopAccount();
    }
  });

  it('waits for hydration switched synchronously by a capture before the route watcher runs', async () => {
    stopService = startHistoryTimestampPageService();
    await whenHistoryTimestampsReady();
    const gate = Promise.withResolvers<Record<string, unknown>>();
    vi.mocked(chrome.storage.local.get).mockImplementationOnce(() => gate.promise);
    history.pushState({}, '', '/u/1/app/second');
    postCapture({ slot: '1' });
    const ready = vi.fn();
    const done = whenHistoryTimestampsReady().then(ready);
    await Promise.resolve();
    await Promise.resolve();
    expect(ready).not.toHaveBeenCalled();
    gate.resolve({});
    await done;
    expect(ready).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('keeps folder and highlight alias lookups working after the timeline stops', async () => {
    stopService = startHistoryTimestampPageService();
    await whenHistoryTimestampsReady();
    document.body.innerHTML = '<main></main>';
    const scope = new PluginScope();
    activateGeminiTimeline(scope, {}, geminiAdapter);
    await scope.dispose();

    postCapture();

    expect(resolveStoredHighlightTurnId('u-0')).toBe(SERVER_TURN_ID);
    expect(createFolderStore().getKnownConversationLastTurnAt(CID)).toBe(TURN_TIME);
  });

  it('a retiring content script does not switch the history observer off for its successor', () => {
    const stopRetiring = startHistoryTimestampPageService();
    postMessage.mockClear();

    stopRetiring();

    expect(observerCommands(postMessage)).not.toContainEqual(
      expect.objectContaining({ type: 'configure', payload: { enabled: false } }),
    );
  });

  it('a folder continuation that resumes after page teardown does not reinstall the history listener', async () => {
    const stopPage = startHistoryTimestampPageService();
    let finishTimestampRead!: () => void;
    vi.spyOn(TimestampService.prototype, 'initialize').mockReturnValue(
      new Promise<void>((resolve) => {
        finishTimestampRead = resolve;
      }),
    );
    const addListener = vi.spyOn(document, 'addEventListener');
    const folders = createFolderStore();
    const tracking = folders.initializeConversationActivityTracking();

    stopPage();
    finishTimestampRead();
    await tracking;
    postCapture();

    expect(historyTimestampStore.getTurns(NATIVE_ID)).toBeNull();
    expect(addListener.mock.calls.filter(([type]) => type === 'click')).toEqual([]);
  });
});

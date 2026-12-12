import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HISTORY_OBSERVER_ATTR,
  HISTORY_OBSERVER_SCHEMA,
} from '@/core/gemini/historyObserverMarker';

import {
  latestHistoryRpcStats,
  watchHistoryRpcStats,
  requestHistoryRpcStats,
  historyRpcStatsExchange,
  readHistoryRpcStats,
} from '../historyRpcStats';

const observerScript = readFileSync(
  resolve(process.cwd(), 'public/conversation-history-observer.js'),
  'utf-8',
);
const NativeXMLHttpRequest = window.XMLHttpRequest;
const BATCH = 'https://gemini.google.com/_/BardChatUi/data/batchexecute';

type ObserverWindow = Window & typeof globalThis & { __gvHistoryObserverInstalled?: boolean };

function dispatchCommand(type: string): void {
  const event = new MessageEvent('message', {
    data: { source: 'gv-history-observer-cmd', type },
    origin: window.location.origin,
  });
  Object.defineProperty(event, 'source', { value: window });
  window.dispatchEvent(event);
}

async function flushPromises(): Promise<void> {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

describe('history observer rpc totals', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let postMessageSpy: ReturnType<typeof vi.fn>;

  const lastStats = () =>
    postMessageSpy.mock.calls
      .map(([message]) => message)
      .filter(
        (message) => message?.source === 'gv-history-observer' && message?.type === 'rpc-stats',
      )
      .at(-1)?.payload;

  beforeEach(() => {
    document.documentElement.removeAttribute(HISTORY_OBSERVER_ATTR);
    delete (window as ObserverWindow).__gvHistoryObserverInstalled;
    fetchMock = vi.fn(() =>
      Promise.resolve({ clone: () => ({ text: () => Promise.resolve('') }) }),
    );
    Object.defineProperty(window, 'fetch', {
      value: fetchMock,
      writable: true,
      configurable: true,
    });
    postMessageSpy = vi
      .spyOn(window, 'postMessage')
      .mockImplementation(() => {}) as unknown as ReturnType<typeof vi.fn>;
    // oxlint-disable-next-line no-eval -- evaluating the observer under test is what this suite exercises
    (0, eval)(observerScript);
  });

  afterEach(() => {
    window.dispatchEvent(new Event('beforeunload'));
    document.documentElement.removeAttribute(HISTORY_OBSERVER_ATTR);
    delete (window as ObserverWindow).__gvHistoryObserverInstalled;
    Object.defineProperty(window, 'XMLHttpRequest', {
      value: NativeXMLHttpRequest,
      writable: true,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it('counts batchexecute responses by rpcid name only, and answers a stats command', async () => {
    window.fetch(`${BATCH}?rpcids=hNvQHb&source-path=%2Fapp%2Fsecret&f.sid=123`);
    window.fetch(`${BATCH}?rpcids=MaZiqc%2CotAQ7b&hl=cs`);
    window.fetch(`${BATCH}?rpcids=bad%20name`);
    window.fetch('https://gemini.google.com/app/other');
    await flushPromises();

    const expected = {
      responses: 3,
      captured: 0,
      rpcids: [
        ['hNvQHb', 1],
        ['MaZiqc', 1],
        ['otAQ7b', 1],
        ['invalid', 1],
      ],
    };
    expect(lastStats()).toEqual(expected);
    expect(JSON.stringify(lastStats())).not.toContain('secret');

    postMessageSpy.mockClear();
    dispatchCommand('stats');
    expect(lastStats()).toEqual(expected);
  });

  it('marks the installed observer without reading unrelated response bodies', async () => {
    expect(document.documentElement.getAttribute(HISTORY_OBSERVER_ATTR)).toBe(
      HISTORY_OBSERVER_SCHEMA,
    );
    const clone = vi.fn();
    fetchMock.mockResolvedValueOnce({ clone });
    await window.fetch('/StreamGenerate');
    expect(clone).not.toHaveBeenCalled();
  });

  it('returns the page its own fetch promise', () => {
    const original = Promise.resolve({ clone: () => ({ text: () => Promise.resolve('') }) });
    fetchMock.mockReturnValue(original);
    expect(window.fetch(`${BATCH}?rpcids=MaZiqc`)).toBe(original);
  });
});

describe('reading the totals in the content script', () => {
  it('keeps valid names and counts, and rejects anything else', () => {
    expect(
      readHistoryRpcStats({
        responses: 4,
        captured: 1,
        rpcids: [['hNvQHb', 1], ['https://x.test/?q=alice', 2], ['MaZiqc', -1], 'x'],
      }),
    ).toEqual({ responses: 4, captured: 1, rpcids: [['hNvQHb', 1]] });
    expect(readHistoryRpcStats({ responses: '4', captured: 0, rpcids: [] })).toBeNull();
    expect(readHistoryRpcStats(null)).toBeNull();
  });
});

describe('watching the totals', () => {
  let stops: (() => void)[] = [];
  const postMessageSpy = vi.fn();

  const asks = () =>
    postMessageSpy.mock.calls.filter(
      ([message]) => message?.source === 'gv-history-observer-cmd' && message?.type === 'stats',
    ).length;

  function reply(responses = 1): void {
    const event = new MessageEvent('message', {
      data: {
        source: 'gv-history-observer',
        type: 'rpc-stats',
        payload: { responses, captured: 0, rpcids: [] },
      },
      origin: window.location.origin,
    });
    Object.defineProperty(event, 'source', { value: window });
    window.dispatchEvent(event);
  }

  beforeEach(() => {
    postMessageSpy.mockClear();
    vi.spyOn(window, 'postMessage').mockImplementation(postMessageSpy);
  });

  afterEach(() => {
    for (const stop of stops) stop();
    stops = [];
    vi.restoreAllMocks();
  });

  it('asks again on request and counts asks and answered asks', () => {
    stops.push(watchHistoryRpcStats());
    expect(asks()).toBe(1);
    expect(historyRpcStatsExchange()).toEqual({ asked: 1, answered: 0 });
    reply();
    expect(historyRpcStatsExchange()).toEqual({ asked: 1, answered: 1 });
    // A total posted after a response, not after an ask, answers nothing.
    reply(2);
    expect(historyRpcStatsExchange()).toEqual({ asked: 1, answered: 1 });
    expect(latestHistoryRpcStats()?.responses).toBe(2);
    requestHistoryRpcStats();
    requestHistoryRpcStats();
    expect(asks()).toBe(3);
    reply(3);
    expect(historyRpcStatsExchange()).toEqual({ asked: 3, answered: 2 });
  });

  it("keeps the newer watcher's totals when an older one stops", () => {
    const stopOld = watchHistoryRpcStats();
    const stopNew = watchHistoryRpcStats();
    stops.push(stopNew);
    reply(5);
    expect(latestHistoryRpcStats()?.responses).toBe(5);
    stopOld();
    expect(latestHistoryRpcStats()?.responses).toBe(5);
    stopNew();
    stops = [];
    expect(latestHistoryRpcStats()).toBeNull();
  });
});

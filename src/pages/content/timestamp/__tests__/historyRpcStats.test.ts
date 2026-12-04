import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readHistoryRpcStats } from '../historyRpcStats';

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

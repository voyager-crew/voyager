import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The response flag may arrive before the shared hook or later via the page loader.
const OBSERVERS = [
  'response-complete-observer.js',
  'usage-observer.js',
  'gemini-network-observer.js',
].map((name) => readFileSync(resolve(process.cwd(), 'public', name), 'utf-8'));

const INSTALL_FLAGS = [
  '__gvResponseCompleteObserverInstalled',
  '__gvUsageObserverInstalled',
  '__gvHistoryObserverInstalled',
] as const;

const NativeXMLHttpRequest = window.XMLHttpRequest;
const nativeFetch = window.fetch;

function resetPage(): void {
  for (const flag of INSTALL_FLAGS) delete (window as unknown as Record<string, unknown>)[flag];
  Object.defineProperty(window, 'XMLHttpRequest', {
    value: NativeXMLHttpRequest,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(window, 'fetch', {
    value: nativeFetch,
    writable: true,
    configurable: true,
  });
}

const stream = 'https://gemini.google.com/_/BardChatUi/data/StreamGenerate';
function install(source: string): void {
  // oxlint-disable-next-line no-eval -- these are the packaged classic page scripts
  (0, eval)(source);
}
describe('shared Gemini network observer', () => {
  beforeEach(() => {
    resetPage();
    vi.spyOn(window, 'postMessage').mockImplementation(() => {});
  });

  afterEach(() => {
    window.dispatchEvent(new Event('beforeunload'));
    vi.restoreAllMocks();
    resetPage();
  });

  it('installs immediately when WebKit has not created the document root yet', () => {
    const root = document.documentElement;
    root.removeAttribute('data-gv-history-observer');
    const before = window.fetch;
    const early = vi.spyOn(document, 'documentElement', 'get').mockReturnValue(null!);
    try {
      install(OBSERVERS[2]);
    } finally {
      early.mockRestore();
    }
    expect(window.fetch).not.toBe(before);
    expect(root.hasAttribute('data-gv-history-observer')).toBe(false);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(root.getAttribute('data-gv-history-observer')).toBe('3');
  });

  it('keeps the page XMLHttpRequest constants and instanceof checks working', () => {
    OBSERVERS.forEach(install);
    expect(window.XMLHttpRequest).not.toBe(NativeXMLHttpRequest);

    const xhr = new window.XMLHttpRequest();

    expect(window.XMLHttpRequest.DONE).toBe(4);
    expect(window.XMLHttpRequest.UNSENT).toBe(0);
    expect(xhr).toBeInstanceOf(window.XMLHttpRequest);
    expect(xhr).toBeInstanceOf(NativeXMLHttpRequest);
    expect(typeof window.XMLHttpRequest.prototype.open).toBe('function');
  });

  it.each(['before', 'after', 'disabled'])(
    'shares one stream read with notification activation %s installation',
    async (timing) => {
      const response = new Response('still readable by Gemini');
      const copy = new Response('synthetic reply');
      const readText = vi.spyOn(copy, 'text');
      const buffer = vi.spyOn(copy, 'arrayBuffer');
      const clone = vi.spyOn(response, 'clone').mockReturnValue(copy);
      const original = Promise.resolve(response);
      window.fetch = vi.fn(() => original);
      const [notifications, usage, network] = OBSERVERS;
      if (timing === 'before') install(notifications);
      install(usage);
      install(network);
      const installed = [window.fetch, window.XMLHttpRequest];
      if (timing === 'after') install(notifications);
      install(network);
      expect([window.fetch, window.XMLHttpRequest]).toEqual(installed);
      expect(window.fetch(stream)).toBe(original);
      const messages = () =>
        vi.mocked(window.postMessage).mock.calls.map(([message]) => message.type);
      await vi.waitFor(() => expect(messages()).toContain('generation-complete'));
      expect(messages().filter((t) => t === 'generation-complete')).toHaveLength(1);
      expect(messages().filter((t) => t === 'request-complete')).toHaveLength(
        timing === 'disabled' ? 0 : 1,
      );
      expect(clone).toHaveBeenCalledTimes(1);
      expect(readText).toHaveBeenCalledTimes(timing === 'disabled' ? 0 : 1);
      if (timing === 'disabled') expect(buffer).not.toHaveBeenCalled();
      expect(await response.text()).toBe('still readable by Gemini');
    },
  );

  it('shares a history batch on the usage route without treating copy text as generation', async () => {
    const response = new Response('body');
    const clone = vi.spyOn(response, 'clone');
    window.fetch = vi.fn(async () => response);
    history.replaceState({}, '', '/u/2/usage');
    OBSERVERS.forEach(install);
    try {
      await window.fetch('/batchexecute?rpcids=hNvQHb', { body: 'BardFrontendService' });
      await vi.waitFor(() => {
        const messages = vi.mocked(window.postMessage).mock.calls.map(([m]) => m);
        expect(
          messages
            .filter((m) => m.type === 'capture')
            .map((m) => m.source)
            .sort(),
        ).toEqual(['gv-history-observer', 'gv-usage-observer']);
        expect(
          messages.some((m) => m.type === 'generation-complete' || m.type === 'request-start'),
        ).toBe(false);
      });
      expect(clone).toHaveBeenCalledTimes(1);
    } finally {
      history.replaceState({}, '', '/');
    }
  });

  it('preserves the page promise and leaves unrelated responses untouched', async () => {
    const response = new Response('ordinary request');
    const clone = vi.spyOn(response, 'clone');
    const original = Promise.resolve(response);
    window.fetch = vi.fn(() => original);
    OBSERVERS.forEach(install);
    expect(window.fetch('https://gemini.google.com/static/site.css')).toBe(original);
    await original;
    expect(clone).not.toHaveBeenCalled();
  });

  it('releases an aborted XHR before its next use and emits one event per consumer', () => {
    class Request extends EventTarget {
      status = 200;
      responseText = '';
      open = vi.fn();
      send = vi.fn();
    }
    Object.defineProperty(window, 'XMLHttpRequest', {
      value: Request,
      configurable: true,
      writable: true,
    });
    OBSERVERS.forEach(install);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', stream);
    xhr.send();
    xhr.dispatchEvent(new Event('abort'));
    xhr.dispatchEvent(new Event('loadend'));
    xhr.open('POST', stream);
    xhr.send();
    xhr.dispatchEvent(new Event('loadend'));
    const messages = vi.mocked(window.postMessage).mock.calls.map(([m]) => m);
    expect(
      messages.filter((m) => m.type === 'request-complete').map((m) => m.payload.outcome),
    ).toEqual(['cancelled', 'success']);
    expect(messages.filter((m) => m.type === 'generation-complete')).toHaveLength(2);
  });
});

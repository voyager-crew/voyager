import { afterEach, beforeEach, vi } from 'vitest';
import browser from 'webextension-polyfill';

import { startFork } from '../index';
import { startForkLinkFinisher } from '../linkFinisher';

vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      sync: { get: vi.fn().mockResolvedValue({}) },
      local: {
        get: vi.fn().mockResolvedValue({}),
        remove: vi.fn().mockResolvedValue(undefined),
        set: vi.fn().mockResolvedValue(undefined),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  },
}));

let cleanup: (() => void) | null = null;
let stopCore: () => void;
export const sendMessageMock = vi.fn();

export function mountFork() {
  cleanup = startFork();
}

export function stopFork() {
  cleanup?.();
  cleanup = null;
}

export const flushMicrotasks = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  stopCore = startForkLinkFinisher();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  vi.mocked(browser.storage.sync.get).mockResolvedValue({});
  vi.mocked(browser.storage.local.get).mockResolvedValue({});
  vi.mocked(browser.storage.local.remove).mockResolvedValue(undefined);
  vi.mocked(browser.storage.local.set).mockResolvedValue(undefined);

  sendMessageMock.mockReset();
  Object.defineProperty(chrome.runtime, 'sendMessage', {
    value: sendMessageMock,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(chrome.runtime, 'lastError', { value: null, configurable: true });
});

afterEach(() => {
  stopFork();
  stopCore();
  vi.clearAllTimers();
  vi.useRealTimers();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  sessionStorage.clear();
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';

import {
  removeRetiredFetchInterceptor,
  syncResponseCompleteObserverRegistration,
} from '../mainWorldRegistration';

const platform = vi.hoisted(() => ({ target: 'chrome', firefox: false }));
vi.mock('@/core/utils/browser', () => ({
  getVoyagerBuildTarget: () => platform.target,
  isFirefox: () => platform.firefox,
}));
const originalScripting = Object.getOwnPropertyDescriptor(chrome, 'scripting');

describe('MAIN-world registrations', () => {
  const registerContentScripts = vi.fn(
    async (_scripts: chrome.scripting.RegisteredContentScript[]) => {},
  );
  const unregisterContentScripts = vi.fn(async () => {});

  beforeEach(() => {
    vi.clearAllMocks();
    platform.target = 'chrome';
    platform.firefox = false;
    registerContentScripts.mockClear();
    unregisterContentScripts.mockClear();
    Object.defineProperty(chrome, 'scripting', {
      value: { registerContentScripts, unregisterContentScripts },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalScripting) Object.defineProperty(chrome, 'scripting', originalScripting);
    else Reflect.deleteProperty(chrome, 'scripting');
  });

  it('removes the old persistent download hook without reading or rewriting preferences', async () => {
    const read = vi.spyOn(chrome.storage.sync, 'get');
    const write = vi.spyOn(chrome.storage.sync, 'set');
    await removeRetiredFetchInterceptor();
    expect(unregisterContentScripts).toHaveBeenCalledWith({ ids: ['gv-fetch-interceptor'] });
    unregisterContentScripts.mockRejectedValueOnce(new Error('No such script'));
    await removeRetiredFetchInterceptor();
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(registerContentScripts).not.toHaveBeenCalled();
  });

  it('keeps response notifications on every packaged host with old download settings', async () => {
    vi.spyOn(chrome.storage.sync, 'get').mockImplementation(async () => ({
      [StorageKeys.WATERMARK_DOWNLOAD_ENABLED]: true,
      [StorageKeys.RESPONSE_COMPLETE_NOTIFICATION_ENABLED]: true,
    }));
    await removeRetiredFetchInterceptor();
    await syncResponseCompleteObserverRegistration();

    const scripts = registerContentScripts.mock.calls.flatMap(([registered]) => registered);
    expect(scripts.map((script) => script.id)).toEqual(['gv-response-complete-observer']);
    const [response] = scripts;
    expect(new Set(response?.matches)).toEqual(
      new Set([
        'https://gemini.google.com/*',
        'https://business.gemini.google/*',
        'https://aistudio.google.com/*',
        'https://aistudio.google.cn/*',
      ]),
    );
  });

  it.each(['firefox', 'safari'])(
    'cleans up response observers without adding MAIN-world copies on %s',
    async (target) => {
      platform.target = target;
      platform.firefox = target === 'firefox';
      const read = vi.spyOn(chrome.storage.sync, 'get');
      await syncResponseCompleteObserverRegistration();
      expect(unregisterContentScripts).toHaveBeenCalledWith({
        ids: ['gv-response-complete-observer'],
      });
      expect(read).not.toHaveBeenCalled();
      expect(registerContentScripts).not.toHaveBeenCalled();
    },
  );
});

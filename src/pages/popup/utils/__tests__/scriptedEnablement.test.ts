import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ScriptedManifest } from '@/features/plugins/scripted/types';

import { enableScriptedWithSiteAccess } from '../scriptedEnablement';

const { calls, containsMock, requestMock, target, stateMocks } = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    containsMock: vi.fn(),
    requestMock: vi.fn(),
    target: { value: 'chrome' as 'chrome' | 'safari' | 'firefox' },
    stateMocks: {
      scriptedReviewHash: vi.fn(async () => {
        calls.push('hash');
        return 'hash';
      }),
      enableScriptedIfUnchanged: vi.fn(async () => {
        calls.push('enable');
        return 'enabled' as const;
      }),
      disableScripted: vi.fn(async () => {
        calls.push('disable');
        return true;
      }),
    },
  };
});

vi.mock('webextension-polyfill', () => ({
  default: { permissions: { contains: containsMock, request: requestMock } },
}));
vi.mock('@/core/utils/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/utils/browser')>()),
  getVoyagerBuildTarget: () => target.value,
  isFirefox: () => target.value === 'firefox',
}));
vi.mock('@/features/plugins/scripted/state', () => stateMocks);
vi.mock('@/features/plugins/runtime/siteRegistration', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/plugins/runtime/siteRegistration')>()),
  pluginToOriginPatternsForActiveUrl: () => ['https://chatgpt.com/*'],
}));

const MANIFEST = { id: 'local.me.script' } as ScriptedManifest;
const URL = 'https://chatgpt.com/c/1';

afterEach(() => {
  calls.length = 0;
  target.value = 'chrome';
  containsMock.mockReset();
  requestMock.mockReset();
  vi.clearAllMocks();
});

describe('turning a scripted creation on in Safari, which grants access only within the click', () => {
  it('asks for the site before any other await, then enables what was reviewed', async () => {
    target.value = 'safari';
    requestMock.mockImplementation(async () => {
      calls.push('request');
      return true;
    });

    // Not awaited: the request has to start in the click's own synchronous turn.
    const result = enableScriptedWithSiteAccess(MANIFEST, URL);
    expect(requestMock).toHaveBeenCalledWith({ origins: ['https://chatgpt.com/*'] });

    expect(await result).toBe('enabled');
    expect(calls).toEqual(['request', 'hash', 'enable']);
    expect(containsMock).not.toHaveBeenCalled();
  });

  it('writes nothing when Safari refuses', async () => {
    target.value = 'safari';
    requestMock.mockRejectedValue(
      new Error('Invalid call to permissions.request(). Must be called during a user gesture.'),
    );

    expect(await enableScriptedWithSiteAccess(MANIFEST, URL)).toBe('denied');
    expect(calls).toEqual([]);
  });
});

describe('turning a scripted creation on in Chrome', () => {
  it('still saves the enable before the prompt, which may close the popup', async () => {
    containsMock.mockResolvedValue(false);
    requestMock.mockImplementation(async () => {
      calls.push('request');
      return true;
    });

    expect(await enableScriptedWithSiteAccess(MANIFEST, URL)).toBe('enabled');
    expect(calls).toEqual(['hash', 'enable', 'request']);
  });
});

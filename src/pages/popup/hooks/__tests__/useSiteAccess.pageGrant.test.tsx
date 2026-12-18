import React, { act, useEffect } from 'react';
import { type Root, createRoot } from 'react-dom/client';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type SiteAccess, type SiteAccessOptions, useSiteAccess } from '../useSiteAccess';

const build = vi.hoisted(() => ({ target: 'firefox' }));
const permissions = vi.hoisted(() => ({
  contains: vi.fn<(access: { origins: string[] }) => Promise<boolean>>(),
  request: vi.fn(async (_: { origins: string[] }) => true),
  listeners: new Set<() => void>(),
}));

vi.mock('webextension-polyfill', () => ({
  default: {
    permissions: {
      contains: permissions.contains,
      request: permissions.request,
      onAdded: {
        addListener: (listener: () => void) => permissions.listeners.add(listener),
        removeListener: (listener: () => void) => permissions.listeners.delete(listener),
      },
      onRemoved: {
        addListener: (listener: () => void) => permissions.listeners.add(listener),
        removeListener: (listener: () => void) => permissions.listeners.delete(listener),
      },
    },
  },
}));

vi.mock('@/core/utils/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/utils/browser')>()),
  getVoyagerBuildTarget: () => build.target,
  isFirefox: () => build.target === 'firefox',
}));

function Harness({
  options,
  capture,
}: {
  options: SiteAccessOptions;
  capture: (value: SiteAccess) => void;
}) {
  const value = useSiteAccess(options);
  useEffect(() => {
    capture(value);
  }, [capture, value]);
  return null;
}

describe('the page grant Prompt Manager reuses after access changes elsewhere', () => {
  let container: HTMLDivElement;
  let root: Root;
  let access: SiteAccess;
  const setPromptCoverage = vi.fn(async () => ({ refusal: null, removed: [] }));

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    permissions.listeners.clear();
    permissions.request.mockClear();
    setPromptCoverage.mockClear();
    // ChatGPT is granted; Claude is not.
    permissions.contains.mockImplementation(async ({ origins }) =>
      origins.every((origin) => origin.includes('chatgpt.com')),
    );
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  async function openOnChatGpt() {
    const options = {
      activeUrl: 'https://chatgpt.com/c/1',
      coverage: {
        customWebsites: [],
        setPromptCoverage,
        removeEntries: vi.fn(),
        restoreEntries: vi.fn(),
        restoreAccess: vi.fn(),
        handleRemoveWebsite: vi.fn(),
      },
      plugins: { pluginManifests: [], pluginState: {}, legacySettings: {} },
      language: 'en',
      t: (key: string) => key,
      onUndoOffer: vi.fn(() => () => {}),
    } as unknown as SiteAccessOptions;
    await act(async () => {
      root.render(<Harness options={options} capture={(value) => (access = value)} />);
    });
    await act(async () => {
      await Promise.resolve();
    });
    // Claude's access is removed in the browser; the lookup that follows has not answered.
    permissions.contains.mockImplementation(() => new Promise<boolean>(() => {}));
    await act(async () => {
      for (const listener of permissions.listeners) listener();
    });
  }

  it('turns on in Firefox without asking, using the grant it looked up', async () => {
    build.target = 'firefox';
    await openOnChatGpt();

    await act(async () => {
      await access.promptSwitch?.setEnabled(true);
    });

    expect(permissions.request).not.toHaveBeenCalled();
    expect(setPromptCoverage).toHaveBeenCalledWith(expect.anything(), true, true);
  });

  it('asks Safari again for the page alone, as the click starts, and turns on', async () => {
    build.target = 'safari';
    await openOnChatGpt();

    await act(async () => {
      await access.promptSwitch?.setEnabled(true);
    });

    expect(permissions.request).toHaveBeenCalledExactlyOnceWith({
      origins: ['https://chatgpt.com/*'],
    });
    expect(setPromptCoverage).toHaveBeenCalledWith(expect.anything(), true, true);
  });

  it('stops in Safari when the page grant was revoked meanwhile', async () => {
    build.target = 'safari';
    permissions.request.mockResolvedValueOnce(false);
    await openOnChatGpt();

    let refusal: unknown;
    await act(async () => {
      refusal = await access.promptSwitch?.setEnabled(true);
    });

    expect(refusal).toBe('denied');
    expect(permissions.request).toHaveBeenCalledOnce();
    expect(setPromptCoverage).not.toHaveBeenCalled();
  });
});

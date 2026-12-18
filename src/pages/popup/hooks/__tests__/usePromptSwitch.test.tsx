import React, { act, useEffect } from 'react';
import { type Root, createRoot } from 'react-dom/client';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type PromptSwitch, type PromptSwitchOptions, usePromptSwitch } from '../usePromptSwitch';

const build = vi.hoisted(() => ({ target: 'chrome' }));
const holdsOrigin = vi.hoisted(() => vi.fn(async () => true));
const request = vi.hoisted(() => vi.fn(async (_: { origins: string[] }) => true));

vi.mock('webextension-polyfill', () => ({ default: { permissions: { request } } }));

vi.mock('@/core/utils/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/utils/browser')>()),
  getVoyagerBuildTarget: () => build.target,
  isFirefox: () => build.target === 'firefox',
}));

vi.mock('../../utils/sitePermissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/sitePermissions')>()),
  holdsOrigin,
}));

const CHATGPT = 'https://chatgpt.com/c/1';

function Harness({
  options,
  capture,
}: {
  options: PromptSwitchOptions;
  capture: (value: PromptSwitch | null) => void;
}) {
  const value = usePromptSwitch(options);
  useEffect(() => {
    capture(value);
  }, [capture, value]);
  return null;
}

describe('the Prompt Manager switch asks within the click where the browser requires it', () => {
  let container: HTMLDivElement;
  let root: Root;
  let promptSwitch: PromptSwitch | null;
  const setPromptCoverage = vi.fn(async () => ({ refusal: null, removed: [] }));

  async function render(pageGranted: boolean | null) {
    const options: PromptSwitchOptions = {
      activeUrl: CHATGPT,
      coverage: { customWebsites: [], setPromptCoverage, restoreEntries: vi.fn() },
      pageGranted,
      name: 'Prompt Manager',
      t: (key) => key,
      onUndoOffer: vi.fn(() => () => {}),
      onSettled: vi.fn(),
    };
    await act(async () => {
      root.render(<Harness options={options} capture={(value) => (promptSwitch = value)} />);
    });
    if (!promptSwitch) throw new Error('no Prompt Manager switch on ChatGPT');
    return promptSwitch;
  }

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    root = createRoot(container);
    promptSwitch = null;
  });

  afterEach(() => {
    act(() => root.unmount());
    build.target = 'chrome';
    holdsOrigin.mockClear();
    request.mockReset().mockResolvedValue(true);
    setPromptCoverage.mockClear();
  });

  it("asks Safari again for the page grant as the click's first await", async () => {
    build.target = 'safari';
    const control = await render(true);

    // Not awaited: the request has to start in the click's own turn.
    const settled = control.setEnabled(true);
    expect(request).toHaveBeenCalledWith({ origins: ['https://chatgpt.com/*'] });
    expect(holdsOrigin).not.toHaveBeenCalled();
    await settled;
    expect(setPromptCoverage).toHaveBeenCalledWith(expect.anything(), true, true);
  });

  it('stops when Safari refuses a page grant it no longer holds, asking nothing more', async () => {
    build.target = 'safari';
    request.mockResolvedValue(false);
    const control = await render(true);

    // The gesture is spent once Safari answers, so a second, wider request would fail too.
    expect(await control.setEnabled(true)).toBe('denied');

    expect(request).toHaveBeenCalledOnce();
    expect(setPromptCoverage).not.toHaveBeenCalled();
  });

  it('lets the coverage hook ask when Safari cannot be asked from this page', async () => {
    build.target = 'safari';
    request.mockRejectedValue(new Error('no permissions API here'));
    const control = await render(true);

    await control.setEnabled(true);

    expect(setPromptCoverage).toHaveBeenCalledWith(expect.anything(), true, false);
  });

  it.each([false, null])(
    'asks Safari for the page itself as the first await when the lookup said %s',
    async (pageGranted) => {
      build.target = 'safari';
      const control = await render(pageGranted);

      await control.setEnabled(true);

      // The exact page origin, never the wildcard coverage asked for after a storage write.
      expect(request).toHaveBeenCalledExactlyOnceWith({ origins: ['https://chatgpt.com/*'] });
      expect(setPromptCoverage).toHaveBeenCalledWith(expect.anything(), true, true);
    },
  );

  it('stops when Safari refuses the page while the lookup had not answered', async () => {
    build.target = 'safari';
    request.mockResolvedValue(false);
    const control = await render(null);

    expect(await control.setEnabled(true)).toBe('denied');
    expect(setPromptCoverage).not.toHaveBeenCalled();
  });

  it('still looks the grant up first in Chrome, whose prompt has no such limit', async () => {
    const control = await render(null);

    await control.setEnabled(true);

    expect(holdsOrigin).toHaveBeenCalledWith('https://chatgpt.com/*');
    expect(setPromptCoverage).toHaveBeenCalledWith(expect.anything(), true, true);
  });
});

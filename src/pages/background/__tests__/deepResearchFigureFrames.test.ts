import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FIGURE_RESPONDER_SCRIPT_ID,
  createDeepResearchFigureFrames,
} from '../deepResearchFigureFrames';

const permissions = vi.hoisted(() => ({ contains: vi.fn(), request: vi.fn() }));
vi.mock('webextension-polyfill', () => ({ default: { permissions } }));

const executeScript = vi.fn(async (): Promise<unknown[]> => []);
const registerContentScripts = vi.fn(async () => {});
const unregisterContentScripts = vi.fn(async () => {});
const getRegisteredContentScripts = vi.fn(
  async (): Promise<chrome.scripting.RegisteredContentScript[]> => [],
);
const message = { type: 'gv.deepResearch.prepareFigureFrames' };
const SANDBOX = { origins: ['https://*.scf.usercontent.goog/*'] };
const RESPONDER = 'assets/figureFrameResponderEntry.ts-AbC123.js';
/** The built manifest: the responder's emitted file among the other content scripts. */
const MANIFEST = {
  content_scripts: [
    { matches: ['https://gemini.google.com/*'], js: ['assets/index.tsx-loader-x.js'] },
    { matches: ['https://gemini.google.com/*'], js: [RESPONDER], all_frames: true },
  ],
} as unknown as chrome.runtime.Manifest;

function sender(overrides: Partial<chrome.runtime.MessageSender> = {}) {
  return {
    id: chrome.runtime.id,
    frameId: 0,
    url: 'https://gemini.google.com/app/abc',
    tab: { id: 7 } as chrome.tabs.Tab,
    ...overrides,
  } satisfies chrome.runtime.MessageSender;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('chrome', {
    ...chrome,
    runtime: { ...chrome.runtime, getManifest: () => MANIFEST },
    scripting: {
      executeScript,
      registerContentScripts,
      unregisterContentScripts,
      getRegisteredContentScripts,
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('Deep Research figure frames', () => {
  it('asks for the sandbox before any await, then reruns the responder in the report tab', async () => {
    permissions.request.mockResolvedValue(true);

    const answer = createDeepResearchFigureFrames().handle(message, sender());
    // The export click's user gesture reaches only a request made synchronously.
    expect(permissions.request).toHaveBeenCalledWith(SANDBOX);
    expect(await answer).toEqual({ ok: true });
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 7, allFrames: true },
      files: [RESPONDER],
    });
  });

  it('still lets the export read the sandbox when the rerun fails', async () => {
    permissions.request.mockResolvedValue(true);
    executeScript.mockRejectedValueOnce(new Error('Frame with ID 4 was removed.'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await createDeepResearchFigureFrames().handle(message, sender())).toEqual({ ok: true });
  });

  it('exports without the sandbox when the user declines', async () => {
    permissions.request.mockResolvedValue(false);
    permissions.contains.mockResolvedValue(false);

    expect(await createDeepResearchFigureFrames().handle(message, sender())).toEqual({
      ok: false,
      error: 'sandbox_not_allowed',
    });
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('uses a standing grant when the browser refuses to prompt', async () => {
    permissions.request.mockRejectedValue(new Error('must be called during a user gesture'));
    permissions.contains.mockResolvedValue(true);

    expect(await createDeepResearchFigureFrames().handle(message, sender())).toEqual({ ok: true });
  });

  it('registers the responder in the sandbox while the grant holds', async () => {
    permissions.contains.mockResolvedValue(true);

    await createDeepResearchFigureFrames().sync();
    expect(registerContentScripts).toHaveBeenCalledWith([
      expect.objectContaining({
        id: FIGURE_RESPONDER_SCRIPT_ID,
        js: [RESPONDER],
        matches: SANDBOX.origins,
        allFrames: true,
        matchOriginAsFallback: true,
        runAt: 'document_start',
      }),
    ]);
  });

  it('keeps a current registration and removes it when the grant goes', async () => {
    getRegisteredContentScripts.mockResolvedValue([
      { id: FIGURE_RESPONDER_SCRIPT_ID, js: [RESPONDER] },
    ]);
    permissions.contains.mockResolvedValue(true);
    await createDeepResearchFigureFrames().sync();
    expect(registerContentScripts).not.toHaveBeenCalled();
    expect(unregisterContentScripts).not.toHaveBeenCalled();

    permissions.contains.mockResolvedValue(false);
    await createDeepResearchFigureFrames().sync();
    expect(unregisterContentScripts).toHaveBeenCalledWith({ ids: [FIGURE_RESPONDER_SCRIPT_ID] });
    expect(registerContentScripts).not.toHaveBeenCalled();
  });

  it.each([
    ['a frame inside the page', { frameId: 3 }],
    ['another site', { url: 'https://example.com/' }],
    ['a page without a tab', { tab: undefined }],
  ])('refuses %s', async (_name, overrides) => {
    expect(await createDeepResearchFigureFrames().handle(message, sender(overrides))).toEqual({
      ok: false,
      error: 'sender_refused',
    });
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('leaves other messages to their owners', () => {
    expect(createDeepResearchFigureFrames().handle({ type: 'gv.other' }, sender())).toBeNull();
  });
});

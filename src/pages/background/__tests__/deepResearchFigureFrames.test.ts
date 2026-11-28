import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installFigureFrameResponder } from '@/core/gemini/deepResearch/figureFrames';

import { createDeepResearchFigureFrames } from '../deepResearchFigureFrames';

const permissions = vi.hoisted(() => ({ contains: vi.fn(), request: vi.fn() }));
vi.mock('webextension-polyfill', () => ({ default: { permissions } }));

const executeScript = vi.fn(async () => []);
const message = { type: 'gv.deepResearch.prepareFigureFrames' };
const SANDBOX = { origins: ['https://*.scf.usercontent.goog/*'] };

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
  vi.stubGlobal('chrome', { ...chrome, scripting: { executeScript } });
});
afterEach(() => vi.unstubAllGlobals());

describe('Deep Research figure frames', () => {
  it('puts the responder in every frame of the report tab', async () => {
    permissions.contains.mockResolvedValue(true);

    expect(await createDeepResearchFigureFrames().handle(message, sender())).toEqual({ ok: true });
    expect(permissions.contains).toHaveBeenCalledWith(SANDBOX);
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 7, allFrames: true },
      func: installFigureFrameResponder,
    });
  });

  it('never stops the export to ask for the sandbox', async () => {
    permissions.contains.mockResolvedValue(false);

    expect(await createDeepResearchFigureFrames().handle(message, sender())).toEqual({
      ok: false,
      error: 'sandbox_not_allowed',
    });
    expect(permissions.request).not.toHaveBeenCalled();
    expect(executeScript).not.toHaveBeenCalled();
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

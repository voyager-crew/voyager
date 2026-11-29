/**
 * Lets a Deep Research report export read the figures Gemini draws in its
 * sandbox (`@/core/gemini/deepResearch/figureFrames`). The manifest already runs
 * the figure responder in every sandbox frame; at export this runs it again in
 * the report tab's frames, for a page whose listeners `document.write` dropped.
 * The sandbox is a required host permission, so an export never stops to ask.
 * Nothing here imports the responder: its entry stays one self-contained script.
 */
import browser from 'webextension-polyfill';

import {
  FIGURE_FRAME_ORIGINS,
  PREPARE_FIGURE_FRAMES_MESSAGE,
} from '@/core/gemini/deepResearch/figureFrames';

const REPORT_HOSTS = new Set(['gemini.google.com', 'business.gemini.google']);

/** The emitted file name keeps the entry's name; see `selfContainedContentScripts`. */
const RESPONDER_ENTRY_NAME = 'figureFrameResponderEntry';

/** The responder's script files in the built manifest, or `null` if it ships none. */
export function findFigureResponderScript(manifest: chrome.runtime.Manifest): string[] | null {
  for (const script of manifest.content_scripts ?? []) {
    const js = script.js ?? [];
    if (js.length === 1 && js[0].includes(RESPONDER_ENTRY_NAME)) return js;
  }
  return null;
}

/** Voyager's own script in the top frame of a Gemini page: the only page that exports reports. */
function isReportPage(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0) return false;
  if (typeof sender.tab?.id !== 'number') return false;
  try {
    const url = new URL(sender.url ?? sender.tab.url ?? '');
    return url.protocol === 'https:' && REPORT_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/** Whether the sandbox is allowed; a browser that withholds required hosts (Firefox) may not. */
async function holdsSandbox(): Promise<boolean> {
  try {
    return (await browser.permissions?.contains?.({ origins: FIGURE_FRAME_ORIGINS })) === true;
  } catch {
    return false;
  }
}

export function createDeepResearchFigureFrames() {
  function handle(
    message: { type: string },
    sender: chrome.runtime.MessageSender,
  ): Promise<unknown> | null {
    if (message.type !== PREPARE_FIGURE_FRAMES_MESSAGE) return null;
    if (!isReportPage(sender)) return Promise.resolve({ ok: false, error: 'sender_refused' });
    const tabId = sender.tab!.id!;
    return (async () => {
      if (!(await holdsSandbox())) return { ok: false, error: 'sandbox_not_allowed' };
      const files = findFigureResponderScript(chrome.runtime.getManifest());
      try {
        // Frames this extension may not read are skipped; the responder ignores non-sandbox frames.
        if (files)
          await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
      } catch (error) {
        // The manifest's responders still answer; only a page rewritten since stays silent.
        console.warn('[Background] Could not rerun the Deep Research figure responder:', error);
      }
      return { ok: true };
    })();
  }

  return { handle };
}

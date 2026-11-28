/**
 * Lets a Deep Research report export read the figures Gemini draws in its
 * sandbox: runs the figure responder in the report tab's frames
 * (`@/core/gemini/deepResearch/figureFrames`). The sandbox is a required host
 * permission, so an export never stops to ask.
 */
import browser from 'webextension-polyfill';

import {
  FIGURE_FRAME_ORIGINS,
  PREPARE_FIGURE_FRAMES_MESSAGE,
  installFigureFrameResponder,
} from '@/core/gemini/deepResearch/figureFrames';

const REPORT_HOSTS = new Set(['gemini.google.com', 'business.gemini.google']);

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
      try {
        // Frames this extension may not read are skipped; the responder ignores non-sandbox frames.
        await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          func: installFigureFrameResponder,
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    })();
  }

  return { handle };
}

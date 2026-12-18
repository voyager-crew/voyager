/**
 * Lets a Deep Research report export read the figures Gemini draws in its
 * sandbox (`@/core/gemini/deepResearch/figureFrames`). The sandbox is an
 * optional host permission: the first export that needs it asks for it, so an
 * update never stops the extension to ask everyone. While the grant holds, the
 * figure responder is registered in every sandbox frame from document_start; at
 * export it also runs again in the report tab's frames, for frames drawn before
 * the grant and pages whose listeners `document.write` dropped.
 * Nothing here imports the responder: its entry stays one self-contained script.
 */
import browser from 'webextension-polyfill';

import {
  FIGURE_FRAME_ORIGINS,
  PREPARE_FIGURE_FRAMES_MESSAGE,
} from '@/core/gemini/deepResearch/figureFrames';

import {
  registerContentScripts,
  unregisterRegisteredContentScripts,
} from './contentScriptRegistration';

const REPORT_HOSTS = new Set(['gemini.google.com', 'business.gemini.google']);

/** The emitted file name keeps the entry's name; see `selfContainedContentScripts`. */
const RESPONDER_ENTRY_NAME = 'figureFrameResponderEntry';

/** The registered copy of the responder in the sandbox's frames. */
export const FIGURE_RESPONDER_SCRIPT_ID = 'gv-deep-research-figure-frames';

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

async function holdsSandbox(): Promise<boolean> {
  try {
    return (await browser.permissions?.contains?.({ origins: FIGURE_FRAME_ORIGINS })) === true;
  } catch {
    return false;
  }
}

/**
 * Asks for the sandbox, answering at once when it is already granted. Called
 * before any await, so the export click's user gesture still reaches the prompt.
 */
async function requestSandbox(): Promise<boolean> {
  try {
    if (browser.permissions?.request)
      return (await browser.permissions.request({ origins: FIGURE_FRAME_ORIGINS })) === true;
  } catch {
    // No user gesture reached this far (Firefox drops it across messages): use a standing grant.
  }
  return holdsSandbox();
}

export function createDeepResearchFigureFrames() {
  // Startup and a permission event can overlap; one reconcile at a time keeps
  // two of them from both registering the same id.
  let reconciling = Promise.resolve();

  /** Keeps the responder registered in the sandbox's frames exactly while the user's grant holds. */
  function sync(): Promise<void> {
    reconciling = reconciling.then(reconcile);
    return reconciling;
  }

  async function reconcile(): Promise<void> {
    const scripting = chrome.scripting;
    if (!scripting?.registerContentScripts) return;
    const files = findFigureResponderScript(chrome.runtime.getManifest());
    const wanted = files !== null && (await holdsSandbox());
    let registered = false;
    try {
      // An update renames the emitted file, so only the current file counts as registered.
      registered = (
        await scripting.getRegisteredContentScripts({ ids: [FIGURE_RESPONDER_SCRIPT_ID] })
      ).some((script) => script.js?.join() === files?.join());
    } catch {
      // Listing failed: register afresh below.
    }
    if (wanted && registered) return;
    await unregisterRegisteredContentScripts(scripting, [FIGURE_RESPONDER_SCRIPT_ID]);
    if (!wanted) return;
    try {
      await registerContentScripts(scripting, [
        {
          id: FIGURE_RESPONDER_SCRIPT_ID,
          js: files,
          matches: FIGURE_FRAME_ORIGINS,
          allFrames: true,
          // The sandbox draws a figure in a `blob:` document only a fallback match reaches.
          matchOriginAsFallback: true,
          runAt: 'document_start',
          persistAcrossSessions: true,
        },
      ]);
    } catch (error) {
      // Without it, figures drawn later are read by the rerun at export instead.
      console.warn('[Background] Could not register the Deep Research figure responder:', error);
    }
  }

  function start(): void {
    void sync();
    chrome.permissions?.onAdded?.addListener(() => void sync());
    chrome.permissions?.onRemoved?.addListener(() => void sync());
  }

  function handle(
    message: { type: string },
    sender: chrome.runtime.MessageSender,
  ): Promise<unknown> | null {
    if (message.type !== PREPARE_FIGURE_FRAMES_MESSAGE) return null;
    if (!isReportPage(sender)) return Promise.resolve({ ok: false, error: 'sender_refused' });
    const tabId = sender.tab!.id!;
    const granted = requestSandbox();
    return (async () => {
      if (!(await granted)) return { ok: false, error: 'sandbox_not_allowed' };
      const files = findFigureResponderScript(chrome.runtime.getManifest());
      try {
        // Frames this extension may not read are skipped; the responder ignores non-sandbox frames.
        if (files)
          await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
      } catch (error) {
        // The registered responders still answer; only a page rewritten since stays silent.
        console.warn('[Background] Could not rerun the Deep Research figure responder:', error);
      }
      return { ok: true };
    })();
  }

  return { handle, start, sync };
}

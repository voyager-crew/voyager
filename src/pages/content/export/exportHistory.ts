import { logger } from '@/core/services/LoggerService';

import { waitForAnyElement, waitForElement } from './domWait';
import type { ExportSite } from './exportSite';
import { watchHistoryRequests } from './historyRequestWatch';
import {
  type PendingExportState,
  clearPendingExportState,
  persistPendingExportState,
} from './pendingExportState';
import {
  computeConversationFingerprint,
  waitForConversationFingerprintChangeOrTimeout,
} from './topNodePreload';

/** Gemini loads ten turns per page, so this stops near 3000 turns. */
const MAX_PRELOAD_PAGES = 300;
const MAX_PRELOAD_RELOADS = 25;

interface HistoryRead {
  readonly site: ExportSite;
  readonly signal: AbortSignal;
  readonly assertCurrent: () => void;
}

function clickPrompt(prompt: HTMLElement): void {
  try {
    prompt.scrollIntoView({ behavior: 'auto', block: 'center' });
    const opts = { bubbles: true, cancelable: true, view: window };
    prompt.dispatchEvent(new MouseEvent('mousedown', opts));
    prompt.dispatchEvent(new MouseEvent('mouseup', opts));
    prompt.click();
  } catch (error) {
    logger.warn('Failed to click the first prompt during export', { error: String(error) });
  }
}

/**
 * A click may reload the page. Save the next attempt before dispatching it,
 * then keep reading in this document only if the list itself expanded.
 * A reload resumes the same state, while a capped read still offers its messages.
 */
export async function preloadExportHistory(
  initial: PendingExportState,
  { site, signal, assertCurrent }: HistoryRead,
): Promise<'ready' | 'partial'> {
  const { history, page } = site;
  if (!history) return 'ready';
  if (initial.accountTag) {
    const tag = await history.account?.waitForTag(signal);
    assertCurrent();
    if (tag !== initial.accountTag || history.account?.tag() !== tag)
      throw new Error('export_conversation_changed');
  }
  let state = initial;
  for (;;) {
    assertCurrent();
    if (state.attempt > MAX_PRELOAD_PAGES || (state.reloads ?? 0) > MAX_PRELOAD_RELOADS) {
      clearPendingExportState(sessionStorage);
      return 'partial';
    }
    if (state.attempt > 0) {
      await waitForAnyElement(history.userSelectors, 15000, signal);
      assertCurrent();
    }

    let top = page.topUserElement();
    if (!top) {
      await waitForElement('body', 2000, signal);
      assertCurrent();
      top = page.collectChatPairs()[0]?.userElement ?? null;
    }
    if (!top) break;
    const selectors = history.fingerprintSelectors?.() ?? [
      ...history.userSelectors(),
      ...history.assistantSelectors(),
    ];
    const before = computeConversationFingerprint(document.body, selectors);
    assertCurrent();
    if (!state.accountTag && history.account) {
      const tag = history.account.tag();
      if (tag) state = { ...state, accountTag: tag };
    }
    state = persistPendingExportState(sessionStorage, state, Date.now());

    // Install the listener first. The history request can start during click().
    const requests = watchHistoryRequests();
    try {
      clickPrompt(top);
      assertCurrent();
      const result = await waitForConversationFingerprintChangeOrTimeout(
        document.body,
        selectors,
        before,
        { signal, loadTimeoutMs: 60000, isLoading: requests.isLoading },
      );
      assertCurrent();
      if (!result.changed) break;
    } finally {
      requests.stop();
    }
  }
  clearPendingExportState(sessionStorage);
  return 'ready';
}

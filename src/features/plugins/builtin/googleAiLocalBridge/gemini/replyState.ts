/**
 * One "reply finished" rule for `turns.waitReply` and `turns.read` on Gemini Web.
 *
 * Live Chrome, background tab: a finished reply shows `.response-footer` but no
 * `responseActions.bars`, and its markdown panel keeps `aria-busy="true"`. A visible tab
 * shows the action bar and can keep the same `aria-busy` for a moment.
 */
import { hasGeminiReplyActivity } from '@/core/gemini/content/message';
import { getGeminiSelectorView } from '@/core/gemini/selectors';

import { isRendered, queryAll } from '../shared/domUtils';
import { hasGeminiStopControl } from './pageReaders';

const FINISH_LABELS = [
  'button[aria-label*="复制"]',
  'button[aria-label*="Copy" i]',
  'button[aria-label*="Good response" i]',
  'button[aria-label*="赞同"]',
];

/** The reply's own footer or action bar; a code block's Copy button never counts. */
export function hasGeminiReplyFinishMarker(reply: HTMLElement): boolean {
  const { profiles } = getGeminiSelectorView();
  const codeBlock = [...profiles['code.host'], 'pre'].join(', ');
  const selector = [...profiles['responseActions.bars'], '.response-footer', ...FINISH_LABELS].join(
    ', ',
  );
  return queryAll<HTMLElement>(reply, selector).some(
    (el) => isRendered(el) && !el.closest(codeBlock),
  );
}

// Live Chrome, background tab: `aria-busy="true"` stays on the markdown panel and on
// `.model-response-label-announcer` of finished replies. Spinners keep counting.
const PROGRESS_SHAPES =
  'mat-progress-spinner, mat-progress-bar, .loading-indicator, bard-avatar.thinking, [data-thinking="true"]';
const isLingeringBusy = (el: HTMLElement): boolean =>
  el.getAttribute('aria-busy') === 'true' && !el.matches(PROGRESS_SHAPES);

/**
 * Spinners and thinking markers in the reply. A bare `aria-busy` is ignored only once the
 * reply shows its finish marker.
 */
export function hasGeminiReplyWorkInProgress(reply: HTMLElement): boolean {
  const finished = hasGeminiReplyFinishMarker(reply);
  return hasGeminiReplyActivity(reply, undefined, (el) => finished && isLingeringBusy(el));
}

/** No stop button and no work in progress in this reply. */
export function isGeminiReplySettled(reply: HTMLElement): boolean {
  return !hasGeminiStopControl() && !hasGeminiReplyWorkInProgress(reply);
}

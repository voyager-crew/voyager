/**
 * One "reply finished" rule for `turns.waitReply` and `turns.read` on Gemini Web.
 *
 * Live Chrome: `.response-footer` mounts with the reply (class `animated`) and gains
 * `complete` when the reply is done. A background tab gets neither `complete` nor
 * `responseActions.bars` until it is shown, and its finished markdown panel can keep
 * `aria-busy="true"`: there a reply counts as finished once it has stayed quiet.
 */
import {
  hasGeminiReplyActivity,
  queryGeminiMediaImages,
  readGeminiAssistantText,
} from '@/core/gemini/content/message';
import { GEMINI_THOUGHTS } from '@/core/gemini/content/packaged';
import { isDeepResearchReportOpen } from '@/core/gemini/deepResearch/reportSurface';
import { getGeminiSelectorView } from '@/core/gemini/selectors';

import { isRendered, normalizeForCompare, queryAll } from '../shared/domUtils';
import type { OpContext } from '../shared/opContext';
import { budgetRemaining } from '../shared/opContext';
import { findDeepResearchPanel, hasGeminiStopControl } from './pageReaders';

const FINISH_LABELS = [
  'button[aria-label*="复制"]',
  'button[aria-label*="Copy" i]',
  'button[aria-label*="Good response" i]',
  'button[aria-label*="赞同"]',
];

// Copy controls inside the body (code blocks, tables, images, thoughts) appear mid-stream.
const BODY_PARTS = ['.code-block', 'table-block', 'model-thoughts', 'pre'];

/** The reply's completed footer, its action bar, or an action-bar button outside the body. */
export function hasGeminiReplyFinishMarker(reply: HTMLElement): boolean {
  const { profiles } = getGeminiSelectorView();
  const body = [
    ...BODY_PARTS,
    ...profiles['content.answer'],
    ...profiles['code.host'],
    ...profiles['generatedImage.container'],
    GEMINI_THOUGHTS,
  ].join(', ');
  const bars = [...profiles['responseActions.bars'], '.response-footer.complete'].join(', ');
  return (
    queryAll<HTMLElement>(reply, bars).some(isRendered) ||
    queryAll<HTMLElement>(reply, FINISH_LABELS.join(', ')).some(
      (el) => isRendered(el) && !el.closest(body),
    )
  );
}

// Live Chrome, background tab: `aria-busy="true"` stays on the markdown panel and on
// `.model-response-label-announcer` of finished replies. Spinners, progress bars and
// thoughts keep counting.
const PROGRESS_SHAPES = [
  'mat-progress-spinner',
  'mat-progress-bar',
  '.loading-indicator',
  'bard-avatar.thinking',
  '[data-thinking="true"]',
  '[role="progressbar"]',
  GEMINI_THOUGHTS,
].join(', ');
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

/**
 * How long a reply in a background tab must stay quiet and unchanged, with no stop button,
 * spinner, progress bar or thinking, to count as finished. A visible tab marks the end
 * within about 600 ms of the stop button going, so it never uses this.
 */
export const GEMINI_QUIET_FINISH_MS = 3_000;

/**
 * A hidden tab with no stop button, spinner, progress bar or thinking, and the reply's
 * footer mounted. Only a hidden tab can miss the finish marker.
 */
export function isGeminiReplyQuiet(reply: HTMLElement): boolean {
  return (
    document.visibilityState === 'hidden' &&
    !hasGeminiStopControl() &&
    !hasGeminiReplyActivity(reply, undefined, isLingeringBusy) &&
    reply.querySelector('.response-footer') !== null
  );
}

/** The streamed thoughts, which can grow while the answer body is still empty. */
export function readGeminiThoughtsText(reply: HTMLElement): string {
  return queryAll<HTMLElement>(reply, GEMINI_THOUGHTS)
    .map((el) => el.textContent ?? '')
    .join('\n');
}

/** The answer text, or an open Deep Research report when the reply itself has none. */
export function readGeminiReplyBody(reply: HTMLElement): string {
  const body = normalizeForCompare(readGeminiAssistantText(reply));
  if (body) return body;
  if (isDeepResearchReportOpen()) {
    const panel = findDeepResearchPanel();
    if (panel) return normalizeForCompare(panel.textContent ?? '');
  }
  return '';
}

/** Sources of the reply's images, audio and video that have loaded a real `src`. */
export function readGeminiReplyMedia(reply: HTMLElement): string[] {
  const mediaEls = [
    ...queryGeminiMediaImages(reply),
    ...queryAll<HTMLElement>(reply, 'audio, video, audio source, video source').filter(isRendered),
  ];
  return mediaEls.map((el) => el.getAttribute('src') ?? '').filter(Boolean);
}

/** Body, thoughts and media of a reply: any change means it is still being written. */
function replyContentKey(reply: HTMLElement): string {
  return [
    readGeminiReplyBody(reply),
    readGeminiThoughtsText(reply),
    ...readGeminiReplyMedia(reply),
  ].join('\u0000');
}

/**
 * For a one-shot read in a hidden tab: whether a reply with a body but without its finish
 * marker stays quiet and unchanged for `GEMINI_QUIET_FINISH_MS`.
 */
export async function waitForGeminiReplyQuiet(
  ctx: OpContext,
  reply: HTMLElement,
): Promise<boolean> {
  if (!isGeminiReplyQuiet(reply)) return false;
  if (!readGeminiReplyBody(reply) && readGeminiReplyMedia(reply).length === 0) return false;
  if (budgetRemaining(ctx, GEMINI_QUIET_FINISH_MS) < GEMINI_QUIET_FINISH_MS) return false;
  const key = replyContentKey(reply);
  const moved = await ctx.waitFor(
    () =>
      !reply.isConnected || replyContentKey(reply) !== key
        ? 'moved'
        : isGeminiReplySettled(reply)
          ? 'settled'
          : !isGeminiReplyQuiet(reply)
            ? 'moved'
            : null,
    { timeoutMs: GEMINI_QUIET_FINISH_MS, recheckMs: 250 },
  );
  return moved !== 'moved';
}

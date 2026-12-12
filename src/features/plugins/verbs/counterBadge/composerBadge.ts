/**
 * The composer badge: one badge above the composer root's inline-end corner,
 * counting the draft as `readComposer` reads it.
 *
 * It sits outside the root's box (`bottom: 100%`), so it can never cover the
 * send button or the text being typed. The root becomes its containing block
 * only when the root is statically positioned; a root that already positions
 * itself keeps its own value, so the host's absolutely placed children stay
 * where they were.
 */
import { findComposer, readComposer } from '@/core/services/composer';
import {
  type AnchorPosition,
  composerRootOf,
  positionAnchor,
  unclippedAnchor,
} from '@/core/services/composer/composerAnchor';
import { onCachedLanguageChange } from '@/utils/i18n';

import { counterLabel, createBadge, isCounterBadge, setBadgeLabel } from './badge';
import { type CounterMetric, countText } from './count';

export interface ComposerBadgeOptions {
  readonly doc: Document;
  readonly selectors: Readonly<Record<string, string>>;
  readonly metric: CounterMetric;
  readonly revalidate?: boolean;
}

/** SPA navigation replaces the composer; the badge follows once the page settles. */
const REBIND_DELAY_MS = 250;
/** Room the badge takes above its anchor: `bottom: calc(100% + 4px)` and an 18px line. */
const BADGE_CLEARANCE_PX = 24;

export function startComposerBadge(options: ComposerBadgeOptions): () => void {
  const { doc, selectors, metric } = options;
  const view = doc.defaultView ?? window;
  const badge = createBadge(doc, 'composer');
  let field: HTMLElement | null = null;
  let anchor: HTMLElement | null = null;
  let anchorPosition: AnchorPosition | undefined;
  let count = 0;
  let frame = 0;
  let rebindTimer: ReturnType<typeof setTimeout> | undefined;

  const render = (): void => setBadgeLabel(badge, counterLabel(metric, count));

  const update = (): void => {
    // Input/observer work crosses a frame boundary; re-prove before reading the retained field.
    if (options.revalidate) bind();
    count = field ? countText(readComposer(field), metric) : 0;
    // An empty draft has nothing to measure; a standing "0" above every new chat is noise.
    badge.hidden = count === 0;
    render();
    anchorPosition?.reapply();
  };

  const scheduleUpdate = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  };

  const releaseAnchor = (): void => {
    badge.remove();
    anchorPosition?.release();
    anchor = null;
    anchorPosition = undefined;
  };

  const fieldObserver = new MutationObserver(scheduleUpdate);

  const bind = (): void => {
    // The page can switch editors without remounting the plugin.
    const next = findComposer(selectors.composer, { doc, requireVisible: false });
    if (next !== field) {
      fieldObserver.disconnect();
      field = next;
      // A host that clears or rewrites a contenteditable draft fires no input event.
      if (field)
        fieldObserver.observe(field, { childList: true, subtree: true, characterData: true });
    }
    const root = composerRootOf(field, selectors.composerRoot);
    const nextAnchor = root && unclippedAnchor(root, view, BADGE_CLEARANCE_PX);
    if (nextAnchor !== anchor) {
      releaseAnchor();
      anchor = nextAnchor;
      if (anchor) anchorPosition = positionAnchor(anchor, view, badge);
    }
    if (anchor && badge.parentElement !== anchor) anchor.append(badge);
  };

  const onInput = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const typed = target.closest<HTMLElement>(selectors.composer);
    if (options.revalidate || (typed && typed !== field)) bind();
    if (typed && typed === field) scheduleUpdate();
  };

  const isOwnRecord = (record: MutationRecord): boolean =>
    Array.from(record.addedNodes).every(isCounterBadge) &&
    Array.from(record.removedNodes).every(isCounterBadge);

  const pageObserver = new MutationObserver((records) => {
    if (records.every(isOwnRecord)) return;
    clearTimeout(rebindTimer);
    rebindTimer = setTimeout(() => {
      bind();
      scheduleUpdate();
    }, REBIND_DELAY_MS);
  });

  doc.addEventListener('input', onInput, true);
  pageObserver.observe(doc.body, { childList: true, subtree: true });
  const stopFollowingLanguage = onCachedLanguageChange(options.revalidate ? update : render);
  bind();
  update();

  return () => {
    doc.removeEventListener('input', onInput, true);
    pageObserver.disconnect();
    fieldObserver.disconnect();
    clearTimeout(rebindTimer);
    if (frame) cancelAnimationFrame(frame);
    stopFollowingLanguage();
    releaseAnchor();
  };
}

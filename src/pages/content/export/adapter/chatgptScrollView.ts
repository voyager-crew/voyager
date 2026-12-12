import {
  findMountedTurnItem,
  findThreadExtent,
  hasPendingHistory,
  mountedTurnItems,
  readTurnKey,
} from '@/core/chatgpt/thread';
import type {
  ExportCrawlDirection,
  ExportCrawlExtent,
  ExportCrawlUpwardScroll,
} from '@/features/plugins/sites/sections/exportCrawlData';

import { claimExportScroll } from '../scrollOwnership';

/**
 * The conversation scroller seen as one axis that starts at the oldest turn.
 *
 * ChatGPT's thread scrolls in a `flex-direction: column-reverse` box (measured
 * live): `scrollTop` is 0 at the newest turn and `-range` at the oldest. Every
 * offset here grows from the conversation's start whichever way the box runs.
 */
interface ScrollAxis {
  /** Offset of the viewport's top from the conversation's start. */
  offset(): number;
  range(): number;
  viewportHeight(): number;
  scrollTo(offset: number): void;
  viewportTop(): number;
}

export interface ScrollViewBehavior {
  readonly extent: ExportCrawlExtent;
  readonly direction: ExportCrawlDirection;
  readonly upwardScroll: ExportCrawlUpwardScroll;
}

const EDGE_TOLERANCE_PX = 2;
/** The measured gap between adjacent items is 12px. */
const COVER_SLACK_PX = 32;
/** A tall last item is crossed in steps of this share of the viewport. */
const TALL_ITEM_STEP = 0.9;

const SCROLLABLE_OVERFLOW = /(auto|scroll|overlay)/;

/**
 * The nearest ancestor of `element` styled to scroll vertically, else null
 * (the window). It need not overflow yet: a thread whose first page fits the
 * viewport overflows only once older history loads, and the crawl must keep
 * scrolling that same box (measured live: the only such ancestor of an item is
 * `[data-app-action-timeline-scroll]`).
 */
function findScrollContainer(element: Element): HTMLElement | null {
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    if (SCROLLABLE_OVERFLOW.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

function isReverseScroller(container: HTMLElement, direction: ExportCrawlDirection): boolean {
  if (direction !== 'auto') return direction === 'reverse';
  const style = getComputedStyle(container);
  return style.flexDirection === 'column-reverse' && /flex/.test(style.display);
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(0, value), Math.max(0, max));
}

function elementScrollView(container: HTMLElement, behavior: ScrollViewBehavior): ScrollAxis {
  const reverse = isReverseScroller(container, behavior.direction);
  const range = () => Math.max(0, container.scrollHeight - container.clientHeight);
  const offset = () => (reverse ? container.scrollTop + range() : container.scrollTop);
  return {
    offset,
    range,
    viewportHeight: () => container.clientHeight,
    scrollTo(next) {
      const target = clamp(next, range());
      // ChatGPT pins the thread to its newest turn and pulls a scripted scroll
      // back down until a wheel moves it up (measured live, November 2026;
      // #1071). A scripted wheel releases the pin and scrolls nothing itself.
      if (behavior.upwardScroll === 'wheelRelease' && target < offset()) {
        container.dispatchEvent(
          new WheelEvent('wheel', { deltaY: -1, bubbles: true, cancelable: true }),
        );
      }
      container.scrollTop = reverse ? target - range() : target;
    },
    viewportTop: () => container.getBoundingClientRect().top,
  };
}

function windowScrollView(): ScrollAxis {
  const scrolling = () => document.scrollingElement || document.documentElement;
  const range = () => Math.max(0, scrolling().scrollHeight - window.innerHeight);
  const offset = () => window.scrollY || scrolling().scrollTop || 0;
  return {
    offset,
    range,
    viewportHeight: () => window.innerHeight,
    scrollTo(next) {
      try {
        window.scrollTo(0, clamp(next, range()));
      } catch {
        scrolling().scrollTop = clamp(next, range());
      }
    },
    viewportTop: () => 0,
  };
}

interface Span {
  readonly top: number;
  readonly bottom: number;
}

/** A stale virtual window can still be mounted after scrolling. */
function coversViewport(
  spans: readonly Span[],
  extent: Span | null,
  viewport: Span,
  startsAtFirst: boolean,
): boolean {
  const first = spans[0];
  const last = spans.at(-1);
  if (!first || !last) return false;
  if (!extent)
    return spans.some((span) => span.bottom > viewport.top && span.top < viewport.bottom);
  // Late pages before the first loaded turn are supplied by the history endpoint.
  const top = Math.max(viewport.top, extent.top, startsAtFirst ? first.top : -Infinity);
  const bottom = Math.min(viewport.bottom, extent.bottom);
  if (bottom <= top) return false;
  if (first.top > top + COVER_SLACK_PX || last.bottom < bottom - COVER_SLACK_PX) return false;
  let edge = first.bottom;
  for (const span of spans) {
    if (span.top - edge > COVER_SLACK_PX) return false;
    edge = span.bottom;
  }
  return true;
}

/** All edges in a sample use one coordinate system and one measurement per element. */
function spanOf(element: Element): Span {
  const { top, height } = element.getBoundingClientRect();
  return { top, bottom: top + height };
}

/** The crawl reasons about mounted turns. Only this view translates them to scroll offsets. */
export function createScrollView(root: HTMLElement, behavior: ScrollViewBehavior) {
  const initial = mountedTurnItems(root);
  const first = initial[0];
  if (!first) throw new Error('chatgpt_export_no_turns');
  const container = findScrollContainer(first);
  const axis = container ? elementScrollView(container, behavior) : windowScrollView();
  const offsetOf = (item: Element) =>
    axis.offset() + item.getBoundingClientRect().top - axis.viewportTop();
  const extentOf = (item: Element) => {
    const box = findThreadExtent(item, behavior.extent);
    return box ? spanOf(box) : null;
  };
  const startsThread = (item: HTMLElement, top: number, extent: Span | null) =>
    (extent ? Math.abs(top - extent.top) <= EDGE_TOLERANCE_PX : axis.offset() <= 1) &&
    !hasPendingHistory(root, item);

  // Capture the reader's place before loading history above it changes absolute offsets.
  const distanceFromEnd = axis.range() - axis.offset();
  const viewTop = axis.viewportTop();
  let anchor: { key: string; delta: number } | undefined;
  for (const item of initial) {
    const span = spanOf(item);
    if (span.bottom > viewTop) {
      anchor = { key: readTurnKey(item), delta: span.top - viewTop };
      break;
    }
  }
  const owner = claimExportScroll(container ?? document.documentElement);
  let anchoredOffset = 0;
  return {
    scrollToStart(loadedFrom?: string | null) {
      const start = loadedFrom ? findMountedTurnItem(root, loadedFrom) : null;
      axis.scrollTo(start ? offsetOf(start) : 0);
    },
    /** During history pagination only the first turn and the scroll range matter. */
    historyHead() {
      const item = mountedTurnItems(root)[0];
      const key = item ? readTurnKey(item) : null;
      return {
        key,
        signature: `${key ?? ''}|${Math.round(axis.range())}`,
        atStart: () =>
          !!item && axis.offset() <= 1 && startsThread(item, spanOf(item).top, extentOf(item)),
      };
    },
    readWindow(loadedFrom: string | null) {
      const mounted = mountedTurnItems(root);
      const allKeys = mounted.map(readTurnKey);
      const start = loadedFrom ? allKeys.indexOf(loadedFrom) : -1;
      const items = start > 0 ? mounted.slice(start) : mounted;
      const keys = start > 0 ? allKeys.slice(start) : allKeys;
      const top = axis.viewportTop();
      const spans = items.map(spanOf);
      const firstItem = items[0];
      const firstSpan = spans[0];
      const extent = firstItem ? extentOf(firstItem) : null;
      const viewport = { top, bottom: top + axis.viewportHeight() };
      return {
        items,
        keys,
        signature: [keys.join(','), Math.round(axis.range()), Math.round(axis.offset())].join('|'),
        covered: coversViewport(spans, extent, viewport, start >= 0),
        atStart: () =>
          loadedFrom
            ? start >= 0
            : !!firstItem && !!firstSpan && startsThread(firstItem, firstSpan.top, extent),
      };
    },
    /** Recheck the tail after asynchronous content extraction may have remounted the list. */
    advance(tail: string): boolean {
      const items = mountedTurnItems(root);
      const item = items.find((candidate) => readTurnKey(candidate) === tail);
      const span = item ? spanOf(item) : null;
      const current = axis.offset();
      if (span && item && item === items.at(-1)) {
        const extent = extentOf(item);
        if (
          extent
            ? Math.abs(span.bottom - extent.bottom) <= EDGE_TOLERANCE_PX
            : current >= axis.range() - 1
        ) {
          return false;
        }
      }
      anchoredOffset = current;
      const delta = span ? span.top - axis.viewportTop() : 0;
      axis.scrollTo(current + (delta > 1 ? delta : axis.viewportHeight() * TALL_ITEM_STEP));
      if (axis.offset() <= current) throw new Error('chatgpt_export_thread_incomplete');
      return true;
    },
    retryShorterStep() {
      axis.scrollTo(anchoredOffset + (axis.offset() - anchoredOffset) / 2);
    },
    async restore(isCurrent: () => boolean, pollMs: number) {
      const canRestore = () => !owner.signal.aborted && root.isConnected && isCurrent();
      try {
        if (!canRestore()) return;
        axis.scrollTo(axis.range() - distanceFromEnd);
        if (!anchor) return;
        owner.watchInput();
        await new Promise((resolve) => window.setTimeout(resolve, pollMs));
        if (!canRestore()) return;
        const item = findMountedTurnItem(root, anchor.key);
        if (item) axis.scrollTo(offsetOf(item) - anchor.delta);
      } finally {
        owner.release();
      }
    },
  };
}

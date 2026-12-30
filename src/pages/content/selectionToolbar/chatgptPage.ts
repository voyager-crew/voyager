import { TURN_ITEM_SELECTOR } from '@/core/chatgpt/thread';

import type { SelectionToolbarPage } from './host';

const EDGE = 10;
const GAP = 8;
/** Rows tried on each side of the selection. ChatGPT's popup and Voyager's Quote take one each. */
const ROWS = 3;
/** The Quote button of the `quoteReply` primitive, which has its own surface on this site. */
const QUOTE_BUTTON = '.gv-quote-reply-button';

interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.left + b.width + GAP &&
  b.left < a.left + a.width + GAP &&
  a.top < b.top + b.height + GAP &&
  b.top < a.top + a.height + GAP;

/** Whether the element floats over the thread: ChatGPT's selection popup, a menu or its composer. */
function floats(element: Element, range: Range): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.matches(TURN_ITEM_SELECTOR) || node.contains(range.commonAncestorContainer)) {
      return false;
    }
    if (['fixed', 'absolute', 'sticky'].includes(getComputedStyle(node).position)) return true;
  }
  return false;
}

/**
 * Reads what is drawn at the spot instead of naming the popup: ChatGPT gives it no stable
 * attribute, and a missed selector would leave the toolbar on top of it unnoticed.
 */
function isFree(box: Box, range: Range, toolbar: HTMLElement): boolean {
  const quote = document.querySelector(QUOTE_BUTTON)?.getBoundingClientRect();
  if (quote?.width && overlaps(box, quote)) return false;
  if (typeof document.elementsFromPoint !== 'function') return true;
  for (const x of [box.left, box.left + box.width / 2, box.left + box.width]) {
    for (const y of [box.top, box.top + box.height / 2, box.top + box.height]) {
      const hit = document.elementsFromPoint(x, y).find((element) => !toolbar.contains(element));
      if (hit && floats(hit, range)) return false;
    }
  }
  return true;
}

/** Below the selection, where ChatGPT draws nothing, then beside or beyond whatever is there. */
function place(range: Range, toolbar: HTMLElement): { top: number; left: number } {
  const { width, height } = toolbar.getBoundingClientRect();
  const bounds = range.getBoundingClientRect();
  const maxTop = Math.max(EDGE, window.innerHeight - height - EDGE);
  const maxLeft = Math.max(EDGE, window.innerWidth - width - EDGE);
  const lefts = [bounds.left + bounds.width / 2 - width / 2, bounds.left, bounds.right - width].map(
    (left) => Math.min(maxLeft, Math.max(EDGE, left)),
  );
  const quote = document.querySelector(QUOTE_BUTTON)?.getBoundingClientRect();
  if (quote?.width) lefts.push(quote.left - GAP - width, quote.right + GAP);
  const rows = Array.from({ length: ROWS }, (_, row) => row * (height + GAP));
  const tops = [
    ...rows.map((offset) => bounds.bottom + GAP + offset),
    ...rows.map((offset) => bounds.top - GAP - height - offset),
  ];
  for (const top of tops) {
    if (top < EDGE || top > maxTop) continue;
    for (const left of lefts) {
      if (left < EDGE || left > maxLeft) continue;
      if (isFree({ top, left, width, height }, range, toolbar)) return { top, left };
    }
  }
  // A selection taller than the screen leaves only its own text to sit on.
  for (const top of rows.map((offset) => maxTop - offset)) {
    for (const left of lefts) {
      if (left < EDGE || left > maxLeft) continue;
      if (isFree({ top, left, width, height }, range, toolbar)) return { top, left };
    }
  }
  return { top: maxTop, left: lefts[0] };
}

/** Which replies count is the action's own answer (`isAvailable`); typing areas never do. */
export const chatGptSelectionPage: SelectionToolbarPage = {
  readRange(selection) {
    const range = selection.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const element = node instanceof Element ? node : node.parentElement;
    return element?.closest('[contenteditable="true"]') ? null : range;
  },
  place,
};

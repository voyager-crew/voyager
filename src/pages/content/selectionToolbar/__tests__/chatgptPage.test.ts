// @vitest-environment-options { "url": "https://chatgpt.com/c/chat-one" }
import { afterEach, beforeEach, expect, it } from 'vitest';

import { chatGptSelectionPage } from '../chatgptPage';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}
const box = (top: number, left: number, width: number, height: number): Box => ({
  top,
  left,
  width,
  height,
});
const domRect = (b: Box): DOMRect =>
  ({ ...b, bottom: b.top + b.height, right: b.left + b.width }) as DOMRect;
const TOOLBAR = { width: 120, height: 38 };
const apart = (a: Box, b: Box): boolean =>
  a.top + a.height <= b.top ||
  b.top + b.height <= a.top ||
  a.left + a.width <= b.left ||
  b.left + b.width <= a.left;

let toolbar: HTMLElement;
let range: Range;

function draw(target: Element, b: Box): void {
  target.getBoundingClientRect = () => domRect(b);
}

/** A positioned element on the page, found where it is drawn. */
function float(className: string, b: Box): void {
  const element = document.createElement('div');
  element.className = className;
  element.style.position = 'fixed';
  draw(element, b);
  document.body.append(element);
}

beforeEach(() => {
  document.body.innerHTML =
    '<main><section data-turn-key="a" style="position:absolute"><p>Selected reply</p></section></main><div id="bar"></div>';
  toolbar = document.getElementById('bar')!;
  draw(toolbar, box(0, 0, TOOLBAR.width, TOOLBAR.height));
  range = document.createRange();
  range.selectNodeContents(document.querySelector('p')!);
  document.elementsFromPoint = (x, y) => [
    ...Array.from(document.body.querySelectorAll<HTMLElement>('body > div')).filter((element) => {
      const b = element.getBoundingClientRect();
      return element !== toolbar && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
    }),
    document.querySelector('section')!,
  ];
});
afterEach(() => {
  document.body.replaceChildren();
  Reflect.deleteProperty(document, 'elementsFromPoint');
});

it.each([
  ['mid-screen', box(300, 300, 200, 20), box(328, 456, 44, 32), box(256, 300, 130, 36)],
  ['at the bottom', box(720, 300, 200, 20), box(680, 456, 44, 32), box(676, 300, 130, 36)],
  ['at the top', box(12, 300, 200, 20), box(40, 456, 44, 32), box(40, 300, 130, 36)],
  ['at the right edge', box(300, 940, 70, 20), box(328, 966, 44, 32), box(256, 880, 130, 36)],
])('covers neither the ChatGPT popup nor Quote %s', (_where, selected, quote, popup) => {
  range.getBoundingClientRect = () => domRect(selected);
  float('gv-quote-reply-button', quote);
  float('native-popup', popup);
  const placed = { ...chatGptSelectionPage.place!(range, toolbar), ...TOOLBAR };
  for (const other of [selected, quote, popup]) expect(apart(placed, other)).toBe(true);
  expect(placed.top).toBeGreaterThanOrEqual(10);
  expect(placed.left).toBeGreaterThanOrEqual(10);
  expect(placed.top + placed.height).toBeLessThanOrEqual(window.innerHeight - 10);
  expect(placed.left + placed.width).toBeLessThanOrEqual(window.innerWidth - 10);
});

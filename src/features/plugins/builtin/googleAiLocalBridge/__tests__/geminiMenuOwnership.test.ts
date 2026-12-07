// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, expect, it, vi } from 'vitest';

import { createGeminiOverlayMenuReader } from '../gemini/pageReaders';

function rect(left: number, top: number): DOMRect {
  return DOMRect.fromRect({ x: left, y: top, width: 100, height: 30 });
}

function menu(left: number, top: number, label: string): HTMLElement {
  const element = document.createElement('gem-popover-menu');
  element.setAttribute('role', 'menu');
  element.innerHTML = '<div role="menuitemradio"></div>';
  element.firstElementChild!.textContent = label;
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(rect(left, top));
  document.body.append(element);
  return element;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('chooses only the newly visible menu closest to the trigger', () => {
  const trigger = document.createElement('button');
  document.body.append(trigger);
  vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(100, 100));
  const read = createGeminiOverlayMenuReader();
  menu(900, 700, 'Unrelated menu');
  const owned = menu(100, 135, 'Model menu');
  expect(read('[role="menuitemradio"]', trigger)).toEqual([owned.firstElementChild]);
});

it('prefers a menu labelled by the trigger when another menu opens closer', () => {
  const trigger = document.createElement('button');
  trigger.id = 'model-trigger';
  document.body.append(trigger);
  vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(100, 100));
  const read = createGeminiOverlayMenuReader();
  menu(100, 135, 'Unrelated menu');
  const owned = menu(400, 200, 'Model menu');
  owned.setAttribute('aria-labelledby', trigger.id);
  expect(read('[role="menuitemradio"]', trigger)).toEqual([owned.firstElementChild]);
});

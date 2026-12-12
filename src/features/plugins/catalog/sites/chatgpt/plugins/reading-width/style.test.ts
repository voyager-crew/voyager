import { afterEach, expect, it } from 'vitest';

import { elementValue, injectStyleText } from '@/tests/pseudoElementPaint';

import css from './style.css?raw';

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
  document.body.removeAttribute('class');
});

it('leaves the new-chat flex wrapper, padded column and legacy footer in charge of layout', () => {
  injectStyleText(css);
  document.body.className = 'gv-plugin-chatgpt-readable';
  document.body.innerHTML = `<main>
    <div class="flex-1 [--thread-content-max-width:42rem]">
      <div class="[--thread-content-max-width:var(--thread-content-responsive-max-width,inherit)] mx-auto max-w-(--thread-body-max-width)">
        <form data-chatgpt-composer><div contenteditable="true" data-composer-markdown></div></form>
      </div>
      <div id="thread-bottom-container" class="max-w-(--thread-content-max-width)"></div>
    </div>
  </main>`;
  const columns = document.querySelectorAll('main div[class]');
  expect(columns).toHaveLength(3);
  for (const column of columns) {
    expect(elementValue(column, '--thread-content-max-width')).toBe(
      'var(--gv-plugin-reading-width, 768px)',
    );
    for (const key of ['max-width', 'width', 'margin-inline'])
      expect(elementValue(column, key)).toBeNull();
  }
});

it('widens both signed-out composer slots without touching unrelated forms', () => {
  injectStyleText(css);
  document.body.className = 'gv-plugin-chatgpt-readable';
  document.body.innerHTML = `<div data-slot="composer"></div>
    <footer data-ds-composer><div data-slot="composer-replacement"><div data-slot="composer">
      <form data-mobile-composer><textarea data-mobile-composer-prompt></textarea></form>
    </div></div></footer>`;
  expect(elementValue(document.body.firstElementChild!, 'max-width')).toBeNull();
  for (const slot of document.querySelectorAll('footer [data-slot]'))
    expect(elementValue(slot, 'max-width')).toBe('var(--gv-plugin-reading-width, 768px)');
});

it('centers current and earlier user turns only when opted in', () => {
  injectStyleText(css);
  document.body.className = 'gv-plugin-chatgpt-readable';
  document.body.innerHTML = `<section data-testid="conversation-turn-1">
    <div data-message-author-role="user"></div><div data-message-author-role="assistant"></div>
  </section><div data-turn-key><div data-chatgpt-search-unit-key><div><span data-user-message-bubble></span></div></div></div>`;
  const turns = document.querySelectorAll(
    '[data-message-author-role=user], [data-chatgpt-search-unit-key], [data-chatgpt-search-unit-key] > div',
  );
  for (const el of turns) expect(elementValue(el, 'align-items')).toBeNull();
  document.body.dataset.gvCenterConversation = 'true';
  for (const el of turns) expect(elementValue(el, 'align-items')).toBe('center');
  expect(
    elementValue(document.querySelector('[data-message-author-role=assistant]')!, 'align-items'),
  ).toBeNull();
  delete document.body.dataset.gvCenterConversation;
});

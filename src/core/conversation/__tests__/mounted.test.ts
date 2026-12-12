import { afterEach, expect, it } from 'vitest';

import { readMountedMessages } from '../mounted';

afterEach(() => document.body.replaceChildren());

it('keeps multiple replies in the same item and never borrows an orphan after a recycled item', () => {
  document.body.innerHTML = `
    <article><p class="user">One</p><div class="reply"><div class="reply">Nested</div></div><div class="reply">Later</div></article>
    <article><p class="user">Pending</p></article>
    <article><div class="reply">Orphan</div></article>
    <article hidden><p class="user">Cached</p></article>`;
  const messages = readMountedMessages({
    root: document,
    user: '.user',
    assistant: '.reply',
    exchange: 'article',
  });
  expect(messages.map((m) => m.host.textContent)).toEqual([
    'One',
    'Nested',
    'Later',
    'Pending',
    'Orphan',
  ]);
  const answers = messages.filter((m) => m.role === 'assistant');
  expect(answers.map((m) => m.prompt)).toEqual([messages[0].host, messages[0].host, null]);
});

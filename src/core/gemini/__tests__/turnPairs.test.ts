import { afterEach, expect, it, vi } from 'vitest';

import {
  createReactReplyLookup,
  createReactTurnReader,
  indexGeminiReplies,
  readReactReplyIds,
} from '../turnPairs';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('indexes a shared article once per scan, including late replies on the next scan', () => {
  document.body.innerHTML =
    '<div data-chat-scrollport><article>' +
    Array.from(
      { length: 100 },
      (_, i) =>
        `<section data-test-id="user-query"></section><section data-test-id="model-response" data-model-response-turn-id="reply-${i}"></section>`,
    ).join('') +
    '</article></div>';
  const article = document.querySelector('article');
  if (!article) throw new Error('Missing article');
  const prompts = article.querySelectorAll('[data-test-id="user-query"]');
  const queries = vi.spyOn(article, 'querySelectorAll');
  const read = createReactTurnReader();
  prompts.forEach((prompt, i) =>
    expect(readReactReplyIds(prompt, read)).toEqual(new Set(['reply-' + i])),
  );
  expect(queries).toHaveBeenCalledTimes(1);
  article.lastElementChild?.remove();
  expect(readReactReplyIds(prompts[99], createReactTurnReader())).toEqual(new Set());
});

it('does not give a prompt the next article’s orphaned reply', () => {
  document.body.innerHTML =
    '<div data-chat-scrollport><article><section data-test-id="user-query"></section></article><article><section data-test-id="model-response"></section></article></div>';
  const [user, reply] = document.querySelectorAll('section');
  expect(createReactReplyLookup([reply])(user)).toEqual({ kind: 'react', reply: null });
});

it('merges alternating hosts with one position check per boundary', () => {
  document.body.innerHTML = '<user-query></user-query><model-response></model-response>'.repeat(
    100,
  );
  const users = Array.from(document.querySelectorAll<HTMLElement>('user-query'));
  const assistants = Array.from(document.querySelectorAll<HTMLElement>('model-response'));
  const positions = vi.spyOn(Node.prototype, 'compareDocumentPosition');
  const { ordered, replies } = indexGeminiReplies(users, assistants);
  expect(positions.mock.calls.length).toBeLessThanOrEqual(199);
  expect(ordered).toEqual(Array.from(document.body.children));
  expect(replies.size).toBe(100);
});

it('repairs a selector-order inversion without changing the preferred input order', () => {
  document.body.innerHTML = '<user-query></user-query><model-response></model-response>'.repeat(3);
  const users = Array.from(document.querySelectorAll<HTMLElement>('user-query'));
  const [first, second, third] = document.querySelectorAll<HTMLElement>('model-response');
  const assistants = [first, third, second];
  const { ordered, replies } = indexGeminiReplies(users, assistants);
  expect(ordered).toEqual(Array.from(document.body.children));
  expect([...replies.values()]).toEqual([first, second, third]);
  expect(assistants).toEqual([first, third, second]);
});

it('does not cross a skipped native prompt in a shared React article', () => {
  document.body.innerHTML = `<div data-chat-scrollport><article>
    <section data-test-id="user-query">pending</section>
    <section data-test-id="user-query" hidden>omitted</section>
    <section data-test-id="model-response">unrelated</section>
  </article></div>`;
  const [user, , reply] = document.querySelectorAll('section');
  const { owners, replies } = indexGeminiReplies([user], [reply]);
  expect(owners.has(reply)).toBe(false);
  expect(replies.has(user)).toBe(false);
});

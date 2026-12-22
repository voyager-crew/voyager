import { afterEach, expect, it } from 'vitest';

import {
  chatArticle,
  mountConversation,
  turn,
} from '@/pages/content/timestamp/__tests__/reactTimestampFixture';

import { readReactPrompt } from '../content/reactPrompt';

afterEach(() => document.body.replaceChildren());

it('reads a sent prompt whose lines are paragraphs, without the controls in it', () => {
  mountConversation(chatArticle(turn('# Source', 'r_1111111111111111', null)));
  const content = document.querySelector('[data-testid="user-prompt-content"]')!;
  content.insertAdjacentHTML('beforeend', '<p>Context</p>');
  content.insertAdjacentHTML('afterend', '<button class="gv-fork-btn"><span>Fork</span></button>');
  const prompt = document.querySelector('section[data-test-id="user-query"]')!;

  expect(prompt.textContent).toContain('Fork');
  expect(readReactPrompt(prompt)!.trim()).toBe('# Source\nContext');
});

it('reads a formula Voyager rendered as it was typed', () => {
  mountConversation(chatArticle(turn('Evaluate', 'r_1111111111111111', null)));
  const line = document.querySelector('[data-testid="user-prompt-content"] p')!;
  line.setAttribute('data-user-latex-original', 'Evaluate $x^2$');
  line.innerHTML = '<span class="gv-user-latex-line">Evaluate x2</span>';
  const prompt = document.querySelector('section[data-test-id="user-query"]')!;

  expect(readReactPrompt(prompt)!.trim()).toBe('Evaluate $x^2$');
  expect(line.textContent).toBe('Evaluate x2');
});

it('leaves the old page to its own reading', () => {
  document.body.innerHTML = '<user-query>Hello</user-query>';
  expect(readReactPrompt(document.querySelector('user-query')!)).toBeNull();
});

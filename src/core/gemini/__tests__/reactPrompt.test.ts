import { afterEach, expect, it } from 'vitest';

import {
  chatArticle,
  mountConversation,
  turn,
} from '@/pages/content/timestamp/__tests__/reactTimestampFixture';

import { reactPromptSays } from '../content/reactPrompt';

afterEach(() => document.body.replaceChildren());

it('recognizes a sent prompt whose lines are paragraphs, without the controls in it', () => {
  mountConversation(chatArticle(turn('# Source', 'r_1111111111111111', null)));
  const content = document.querySelector('[data-testid="user-prompt-content"]')!;
  content.insertAdjacentHTML('beforeend', '<p>Context</p>');
  content.insertAdjacentHTML('afterend', '<button class="gv-fork-btn"><span>Fork</span></button>');
  const prompt = document.querySelector('section[data-test-id="user-query"]')!;

  expect(prompt.textContent).toContain('Fork');
  expect(reactPromptSays(prompt, '# Source\n\nContext')).toBe(true);
  expect(reactPromptSays(prompt, '# Source\n\nOther')).toBe(false);
});

it('leaves the old page to its own reading', () => {
  document.body.innerHTML = '<user-query>Hello</user-query>';
  expect(reactPromptSays(document.querySelector('user-query')!, 'Hello')).toBe(false);
});

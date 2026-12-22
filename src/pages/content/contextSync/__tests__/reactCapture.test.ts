// @vitest-environment-options { "url": "https://gemini.google.com/app/abc" }
/**
 * "Sync to IDE" capture on the new Gemini web app (#1113): the chat is read from the React
 * page, whose prompt is `section[data-test-id="user-query"]` and whose reply is
 * `section[data-test-id="model-response"]`.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  chatArticle,
  mountConversation,
  turn,
} from '../../timestamp/__tests__/reactTimestampFixture';
import { ContextCaptureService } from '../capture';

beforeEach(() => {
  // jsdom lays nothing out: every turn is on screen, and `innerText` is its text.
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    get() {
      return this.textContent ?? '';
    },
  });
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as { innerText?: string }).innerText;
});

it('captures every prompt and reply of a React conversation', async () => {
  mountConversation(
    chatArticle(
      turn('first prompt', 'r_1111111111111111', null),
      turn('latest prompt', 'r_2222222222222222', null, true),
    ),
  );
  // The suite's fixture answers every reply with the same text; tell the two apart.
  document.querySelectorAll('[data-model-response-turn-id]').forEach((reply, index) => {
    reply.textContent = index === 0 ? 'first answer' : 'latest answer';
  });

  // Voyager's own fork button sits in the prompt; it is not conversation text.
  document
    .querySelector('[data-testid="user-prompt-bubble"]')!
    .insertAdjacentHTML('beforeend', '<button class="gv-fork-btn"><span>Fork</span></button>');

  const nodes = await ContextCaptureService.getInstance().captureDialogue();

  expect(nodes.map((node) => [node.is_user_likely, node.is_ai_likely, node.text])).toEqual([
    [true, false, 'first prompt'],
    [false, true, 'first answer'],
    [true, false, 'latest prompt'],
    [false, true, 'latest answer'],
  ]);
});

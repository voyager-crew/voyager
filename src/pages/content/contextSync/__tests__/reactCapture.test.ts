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

const texts = async () =>
  (await ContextCaptureService.getInstance().captureDialogue()).map((node) => node.text);

it('keeps each answer under its own prompt when a reply has no id or is missing', async () => {
  mountConversation(
    chatArticle(
      turn('stopped', 'r_1111111111111111', null),
      turn('no id yet', null, null),
      turn('last', 'r_2222222222222222', null, true),
    ),
  );
  document.querySelector('section[data-test-id="model-response"]')!.remove();
  document.querySelectorAll('[data-highlight-to-ask-host]').forEach((reply, index) => {
    reply.textContent = `answer ${index + 1}`;
  });

  expect(await texts()).toEqual(['stopped', 'no id yet', 'answer 1', 'last', 'answer 2']);
});

it('keeps the lines of a prompt apart', async () => {
  mountConversation(chatArticle(turn('line 1', 'r_1111111111111111', null)));
  document
    .querySelector('[data-testid="user-prompt-content"]')!
    .insertAdjacentHTML('beforeend', '<p>line 2</p>');

  expect((await texts())[0]).toBe('line 1\nline 2');
});

it('syncs a formula Voyager rendered as it was typed', async () => {
  mountConversation(chatArticle(turn('Evaluate', 'r_1111111111111111', null)));
  const line = document.querySelector('[data-testid="user-prompt-content"] p')!;
  line.setAttribute('data-user-latex-original', 'Evaluate $x^2$');
  line.innerHTML = '<span class="gv-user-latex-line">Evaluate x2</span>';

  expect((await texts())[0]).toBe('Evaluate $x^2$');
});

it('captures an uploaded image, which the page draws as a button', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, blob: async () => new Blob(['image'], { type: 'image/png' }) })),
  );
  mountConversation(chatArticle(turn('', 'r_1111111111111111', null)));
  document
    .querySelector('section[data-test-id="user-query"]')!
    .insertAdjacentHTML(
      'afterbegin',
      '<div><button><div><img src="https://lh3.google.com/gg/upload"></div></button></div>',
    );

  const [prompt] = await ContextCaptureService.getInstance().captureDialogue();
  vi.unstubAllGlobals();

  expect(prompt).toMatchObject({ is_user_likely: true });
  expect(prompt.images).toHaveLength(1);
});

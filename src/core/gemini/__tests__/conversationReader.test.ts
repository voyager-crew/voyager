// @vitest-environment-options { "url": "https://gemini.google.com/u/1/app/a" }
import { afterEach, expect, it } from 'vitest';

import { createGeminiConversationReader } from '../conversationReader';
import { readGeminiContentTurns } from '../conversationTurns';
import { getBundledGeminiSelectorView, initializeGeminiSelectors } from '../selectors';

const reader = createGeminiConversationReader();

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  history.replaceState(null, '', '/u/1/app/a');
});

it('re-reads the native id and only hashes an account control or the active route slot', () => {
  const initial = reader.identity();
  expect(initial).toEqual({
    siteId: 'gemini',
    conversationId: 'a',
    accountKey: expect.stringMatching(/^gemini:/),
  });
  document.body.innerHTML =
    '<model-response><button data-email="reply@example.org"></button></model-response>';
  expect(reader.identity()).toEqual(initial);
  history.pushState(null, '', '/u/2/gem/coach/a');
  const second = reader.identity();
  expect(second.conversationId).toBe('a');
  expect(second.accountKey).not.toBe(initial.accountKey);
  document.body.innerHTML = '<button data-email="private@example.org"></button>';
  expect(reader.identity().accountKey).not.toBe(second.accountKey);
  expect(reader.identity().accountKey).not.toContain('private');
  document.body.replaceChildren();
  history.pushState(null, '', '/app/new');
  expect(reader.identity()).toEqual({ siteId: 'gemini', accountKey: null, conversationId: null });
  history.pushState(null, '', '/notebook/book-id');
  expect(reader.identity().conversationId).toBe('book-id');
});

it('selects the visible native thread and keeps pending and orphaned Angular hosts separate', () => {
  document.body.innerHTML = `
    <main hidden><user-query>cached</user-query><button aria-label="Stop"></button></main>
    <main id="current">
      <dialog open><user-query>copy</user-query></dialog>
      <div data-gv-layer><user-query>overlay</user-query></div>
      <deep-research-immersive-panel><model-response>report</model-response></deep-research-immersive-panel>
      <div class="conversation-container" id="first"><user-query><div class="user-query-container">Pending</div></user-query></div>
      <div class="conversation-container" id="second"><model-response>Unrelated</model-response></div>
      <div class="conversation-container" id="third">
        <user-query data-turn-key="prompt"><div class="user-query-container">Q</div></user-query>
        <model-response><message-content>Answer</message-content></model-response>
      </div>
    </main>`;
  const { messages, root, generating } = reader.read();
  expect(root).toBe(document.getElementById('current'));
  expect(generating).toBe(false);
  expect(messages.map((message) => message.key)).toEqual([
    'first:user',
    'second:assistant',
    'prompt',
    'third:assistant',
  ]);
  expect(messages[1]).toMatchObject({ role: 'assistant', prompt: null });
  expect(messages[3]).toMatchObject({ role: 'assistant', prompt: messages[2].host });
});

it('keeps the React reply window within its original article and recomputes after a remount', () => {
  document.body.innerHTML = `<div data-chat-scrollport>
    <article id="shared">
      <section data-test-id="user-query">one</section>
      <section data-test-id="model-response"><p>1</p></section>
      <section data-test-id="user-query">pending</section>
    </article>
    <article><section data-test-id="model-response">orphan</section></article>
  </div>`;
  const before = reader.messages();
  expect(before.map((message) => message.key)).toEqual([null, null, null, null]);
  expect(before[1]).toMatchObject({ prompt: before[0].host });
  expect(before[3]).toMatchObject({ prompt: null });
  const turns = readGeminiContentTurns(getBundledGeminiSelectorView(), document);
  expect(turns.replies.has(before[2].host)).toBe(false);
  document
    .getElementById('shared')
    ?.insertAdjacentHTML(
      'beforeend',
      '<section data-test-id="model-response" aria-busy="true">2</section>',
    );
  const after = reader.read();
  expect(after.generating).toBe(true);
  expect(after.messages[3]).toMatchObject({ prompt: before[2].host });
  expect(after.messages[4]).toMatchObject({ prompt: null });
});

it('reads authored lines, preview files, generated media and thoughts separately without mutating the page', () => {
  document.body.innerHTML = `<div class="conversation-container">
    <user-query>
      <user-query-file-preview><img class="preview-image" id="upload" src="blob:input"><div data-test-id="uploaded-file">a.pdf</div></user-query-file-preview>
      <p class="query-text-line">First</p><p class="query-text-line">Second<br>Third</p>
    </user-query>
    <model-response>
      <model-thoughts data-thinking="true"><div class="thoughts-container">
        <div class="thoughts-content"><message-content>Thought</message-content></div>
      </div></model-thoughts>
      <message-content id="answer">Answer<button>Copy</button></message-content>
      <generated-image><img id="generated" src="blob:output"></generated-image>
      <message-actions><img src="https://lh3.googleusercontent.com/extra"></message-actions>
      <a download href="example.pdf">Download</a>
    </model-response></div>`;
  const initial = document.body.innerHTML;
  const { messages, generating } = reader.read();
  expect(generating).toBe(true);
  const user = reader.content(messages[0]);
  expect(user.text).toBe('First\nSecond\nThird');
  expect(user.images).toEqual([document.getElementById('upload')]);
  expect(user.attachments.map((el) => el.textContent)).toEqual(['a.pdf']);
  const answer = reader.content(messages[1]);
  expect(answer.body).toBe(document.getElementById('answer'));
  expect(answer.text).toBe('Answer');
  expect(answer.images).toEqual([document.getElementById('generated')]);
  expect(answer.attachments.map((el) => el.tagName)).toEqual(['A']);
  expect(answer.thoughts.map((el) => el.textContent)).toEqual(['Thought']);
  expect(document.body.innerHTML).toBe(initial);
});

it('does not borrow an editor, send control or menu from a dialog or a second trigger', () => {
  document.body.innerHTML = `
    <dialog open><textarea></textarea><button aria-label="Send message"></button></dialog>
    <div class="conversation-container"><user-query><textarea></textarea></user-query></div>
    <div data-chat-composer-dock><form>
      <div id="prompt" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"></div>
      <button id="send" aria-label="Send message"></button>
    </form></div>
    <bard-sidenav><button id="open" aria-controls="portal" aria-expanded="true"></button></bard-sidenav>
    <div id="portal"><gem-menu role="menu" id="owned"></gem-menu></div>
    <div id="other" role="menu"></div>`;
  expect(reader.composer()).toBe(document.getElementById('prompt'));
  const send = document.getElementById('send')!;
  expect(reader.sendButton()).toBe(send);
  send.setAttribute('aria-label', 'Stop generating');
  expect(reader.sendButton()).toBeNull();
  expect(reader.read().generating).toBe(true);
  expect(reader.sidebar()).toBe(document.querySelector('bard-sidenav'));
  const button = document.getElementById('open')!;
  expect(reader.menu(button)).toBe(document.getElementById('owned'));
  button.setAttribute('aria-owns', 'other');
  expect(reader.menu(button)).toBeNull();
});

it('rejects incomplete online host selectors as a whole and ignores invalid local preferences', async () => {
  document.body.innerHTML = `<main>
    <user-query class="online"><div class="user-query-container">A</div></user-query>
    <model-response>A1</model-response>
    <user-query><div class="user-query-container">B</div></user-query>
    <model-response>B1</model-response>
  </main>`;
  const selected = initializeGeminiSelectors({
    host: 'gemini.google.com',
    doc: document,
    lifetime: new AbortController().signal,
    bundledRevision: 0,
    read: async () => ({
      id: 'gemini',
      catalogRevision: 1,
      locators: {
        'turn.userWithHosts': ['.online'],
        'turn.assistantWithHosts': ['.missing'],
      },
    }),
  });
  try {
    await selected.ready;
    localStorage.setItem('geminiTimelineUserTurnSelector', '[');
    const { messages } = reader.read();
    expect(messages.map(({ host }) => host.textContent)).toEqual(['A', 'A1', 'B', 'B1']);
    expect(readGeminiContentTurns(getBundledGeminiSelectorView(), document).replies.size).toBe(2);
  } finally {
    selected.stop();
  }
});

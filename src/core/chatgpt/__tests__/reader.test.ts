// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://chatgpt.com/" }
import { afterEach, expect, it, vi } from 'vitest';

import { initializeSiteSelectors, type SiteSelectorLifetime } from '@/core/selectors';

import { CHATGPT_ACCOUNT_ID_ATTRIBUTES, settledConversationId } from '../identity';
import { createChatGptConversationReader, settleDraftReplies } from '../reader';
import {
  findReply,
  generatedImagesOf,
  mountedTurnItems,
  readTurnFingerprint,
  replyTextOf,
} from '../thread';

let lifetime: SiteSelectorLifetime | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  lifetime?.stop();
  lifetime = undefined;
  document.body.replaceChildren();
  for (const attribute of CHATGPT_ACCOUNT_ID_ATTRIBUTES)
    document.documentElement.removeAttribute(attribute);
  history.replaceState(null, '', '/');
});

it('picks the signed-out composer and its own submit, ignoring search and other forms', () => {
  document.body.innerHTML = `<main>
    <form><textarea name="prompt"></textarea><button type="submit">Search</button></form>
    <form data-mobile-composer><textarea data-mobile-composer-prompt></textarea>
      <button type="submit" data-composer-submit>Send</button></form>
  </main>`;
  const reader = createChatGptConversationReader();
  expect(reader.composer()).toBe(document.querySelector('[data-mobile-composer-prompt]'));
  expect(reader.sendButton()).toBe(document.querySelector('[data-composer-submit]'));
  document.querySelector('form[data-mobile-composer]')!.remove();
  expect(reader.composer()).toBeNull();
  expect(reader.sendButton()).toBeNull();
});

it('reads the current account and route again as a draft becomes a settled project conversation', () => {
  const reader = createChatGptConversationReader();
  history.replaceState(null, '', '/u/3/g/g-p-project/c/local-chatgpt:uuid');
  document.documentElement.setAttribute('data-theme-user-id', 'private-user');
  expect(reader.identity()).toEqual({ siteId: 'chatgpt', conversationId: null, accountKey: null });
  document.documentElement.setAttribute('data-theme-account-id', 'private-team');
  const before = reader.identity();
  expect(before.accountKey).toMatch(/^chatgpt:/);
  expect(before.accountKey).not.toContain('private-');
  history.replaceState(null, '', '/u/3/g/g-project/c/abc_123?q=x#later');
  expect(reader.read().identity).toEqual({ ...before, conversationId: 'abc_123' });
  document.documentElement.setAttribute('data-theme-account-id', 'other-team');
  expect(reader.identity().accountKey).not.toBe(before.accountKey);
  document.documentElement.removeAttribute('data-theme-user-id');
  expect(reader.identity().accountKey).toBeNull();
});

it('pairs only within the same live turn and re-reads regenerated replies and route changes', () => {
  history.replaceState(null, '', '/c/current');
  document.body.innerHTML = `
    <main hidden><section data-turn-key="q"><div data-user-message-bubble>Cached</div></section><button data-testid="stop-button"></button></main>
    <main id="current">
      <section data-turn-key="q">
        <div data-turn-key="nested"><div data-user-message-bubble>Quoted prompt</div></div>
        <p data-user-message-bubble>Prompt</p>
        <div data-chatgpt-selection-conversation-id="current" data-chatgpt-selection-message-id="old">Answer</div>
      </section>
      <section data-turn-key="q"><p data-user-message-bubble>Duplicate</p></section>
      <section data-turn-key="pending"><p data-user-message-bubble>Waiting</p></section>
      <section data-turn-key="orphan"><div data-chatgpt-selection-message-id="alone">Only reply</div></section>
    </main>`;
  const reader = createChatGptConversationReader();
  const { root, messages, generating } = reader.read();
  expect(root).toBe(document.getElementById('current'));
  expect(generating).toBe(false);
  expect(messages.map(({ key, role }) => [role, key])).toEqual([
    ['user', 'q'],
    ['assistant', 'old'],
    ['user', 'pending'],
    ['assistant', 'alone'],
  ]);
  expect(messages[0].host.textContent).toBe('Prompt');
  expect(messages[1]).toMatchObject({ prompt: messages[0].host });
  expect(messages[3]).toMatchObject({ prompt: null });
  const [item] = mountedTurnItems(document);
  const version = readTurnFingerprint(item);
  messages[1].host.setAttribute('data-chatgpt-selection-message-id', 'new');
  expect(readTurnFingerprint(item)).not.toBe(version);
  expect(reader.read().messages[1].key).toBe('new');
  history.replaceState(null, '', '/c/another');
  expect(reader.read().messages.map(({ key }) => key)).not.toContain('q');
});

it('reads a chat started on this page, whose replies keep its draft id until a reload', () => {
  document.body.innerHTML = `<main><section data-turn-key="q">
    <p data-user-message-bubble>Prompt</p>
    <div data-chatgpt-selection-conversation-id="local-chatgpt:draft" data-chatgpt-selection-message-id="a">Answer</div>
  </section></main>`;
  const reader = createChatGptConversationReader();
  const keys = () => reader.read().messages.map(({ key }) => key);
  history.replaceState(null, '', '/c/started');
  expect(keys()).toEqual([]);
  settleDraftReplies();
  expect(keys()).toEqual(['q', 'a']);
  // Another chat opens before this one unmounts.
  history.replaceState(null, '', '/c/another');
  settleDraftReplies();
  expect(keys()).toEqual([]);
  history.replaceState(null, '', '/c/started');
  expect(keys()).toEqual(['q', 'a']);
});

it('preserves multiline text, file cards, original uploads and generated images without editing the page', () => {
  document.body.innerHTML = `
    <main><section data-turn-key="first">
      <div data-chatgpt-search-unit-key="first:user">
        <div role="group" aria-label="paper.pdf"><div data-default-action><button aria-label="paper.pdf">Download</button></div></div>
        <img id="upload" src="blob:upload"><div data-user-message-bubble>First<br>Second</div>
      </div>
      <div data-chatgpt-search-unit-key="first:assistant"><h4 data-conversation-role="assistant">ChatGPT 说</h4>
        <div data-markdown-text-style="assistant-message">Answer <button>Copy</button></div>
      </div>
      <div data-response-body="gallery"><button data-testid="generated-image-preview"><img id="generated" src="blob:answer"></button><button>Edit</button></div>
    </section></main>`;
  const initial = document.body.innerHTML;
  const reader = createChatGptConversationReader();
  const { messages } = reader.read();
  const prompt = reader.content(messages[0]);
  expect(prompt.text).toBe('First\nSecond');
  expect(prompt.attachments).toEqual([document.querySelector('[role="group"]')]);
  expect(prompt.images).toEqual([document.getElementById('upload')]);
  const answer = reader.content(messages[1]);
  expect(answer.body).toBe(document.querySelector('[data-markdown-text-style]'));
  expect(answer.text).toBe('Answer');
  expect(answer.images).toEqual([document.getElementById('generated')]);
  expect(document.body.innerHTML).toBe(initial);
});

it('tracks an image-only reply while its preview is visible but the native turn is still in progress', () => {
  document.body.innerHTML = `<main><section data-turn-key="q" data-talvt-turn-state="in_progress">
    <div data-response-body="gallery"><button data-testid="generated-image-preview"><img src="about:blank"><img src="blob:done"></button><button>Edit</button></div>
    <div hidden><button data-testid="generated-image-preview"><img src="blob:stale"></button></div>
  </section></main>`;
  const reader = createChatGptConversationReader();
  const [item] = mountedTurnItems(document);
  const { messages, generating } = reader.read();
  expect(generating).toBe(true);
  expect(messages[0].host).toBe(findReply(item));
  expect(reader.content(messages[0])).toMatchObject({ text: '', images: generatedImagesOf(item) });
  expect(reader.content(messages[0]).images).toHaveLength(1);
  item.setAttribute('data-talvt-turn-state', 'complete');
  expect(reader.read().generating).toBe(false);
});

it('uses the current page composer, its send control and its owned menu only', () => {
  document.body.innerHTML = `
    <main hidden><form><textarea id="prompt-textarea"></textarea><button type="submit">Stale</button></form></main>
    <main><form><textarea id="prompt-textarea"></textarea><button type="submit">Send</button></form></main>
    <nav aria-label="History"><button aria-controls="menu" aria-expanded="true">More</button></nav>
    <div role="menu" id="other"></div><div role="menu" id="menu"></div>`;
  const reader = createChatGptConversationReader();
  expect(reader.composer()).toBe(document.querySelector('main:not([hidden]) textarea'));
  expect(reader.sendButton()?.textContent).toBe('Send');
  expect(reader.sidebar()).toBe(document.querySelector('nav'));
  const trigger = document.querySelector('nav button');
  if (!(trigger instanceof HTMLElement)) throw new Error('missing trigger');
  expect(reader.menu(trigger)).toBe(document.getElementById('menu'));
  trigger.setAttribute('aria-owns', 'other');
  expect(reader.menu(trigger)).toBeNull();
  document
    .querySelector('main:not([hidden]) form')
    ?.insertAdjacentHTML('beforeend', '<button type="button" aria-label="停止"></button>');
  expect(reader.read().generating).toBe(true);
});

it('keeps a zero-content virtual shell between a legacy prompt and an unrelated reply', () => {
  document.body.innerHTML = `<main>
    <section data-turn-id-container="q"><div data-message-author-role="user">Question</div></section>
    <section data-turn-id-container="missing"></section>
    <section data-turn-id-container="a"><div data-message-author-role="assistant">Answer</div></section>
  </main>`;
  const { messages } = createChatGptConversationReader().read();
  expect(messages.map(({ key }) => key)).toEqual(['q', 'a']);
  expect(messages[1]).toMatchObject({ role: 'assistant', prompt: null });
});

it('reads public thread ids and streaming markers without allowing a bridge operation on a public route', () => {
  history.replaceState(null, '', '/uc/public');
  document.body.innerHTML = `<main><div data-mobile-thread>
    <div data-message-role="user" id="u"><div data-user-message-bubble>Hello</div><button>Edit</button></div>
    <div data-message-role="assistant" data-message-id="a" data-message-streaming><div data-assistant-markdown-root>Hi</div><button>Copy</button></div>
  </div></main>`;
  const reader = createChatGptConversationReader();
  const { identity, messages, generating } = reader.read();
  expect(identity.conversationId).toBe('public');
  expect(settledConversationId()).toBeNull();
  expect(messages.map(({ key }) => key)).toEqual(['u', 'a']);
  expect(messages[1]).toMatchObject({ role: 'assistant', prompt: messages[0].host });
  expect(messages.map((message) => reader.content(message).text)).toEqual(['Hello', 'Hi']);
  expect(generating).toBe(true);
});

it('reproves repaired turn bodies after mounting and keeps every original node in the supplied document', async () => {
  const reader = createChatGptConversationReader(document);
  lifetime = initializeSiteSelectors('chatgpt', {
    host: 'chatgpt.com',
    doc: document,
    lifetime: new AbortController().signal,
    bundledRevision: 0,
    read: async () => ({
      id: 'chatgpt',
      catalogRevision: 1,
      selectors: { userTurn: '.question', assistantTurn: '.answer' },
    }),
  });
  await lifetime.ready;
  document.body.innerHTML = `<main><div data-turn-key="q"><div data-chatgpt-search-unit-key="q:user"><div class="question">Question</div></div>
    <div data-chatgpt-search-unit-key="q:assistant"><h4 data-conversation-role="assistant">ChatGPT said</h4><div class="answer">Answer</div></div></div></main>`;
  const { messages } = reader.read();
  expect(messages.map(({ host }) => host)).toEqual([
    document.querySelector('.question'),
    document.querySelector('.answer'),
  ]);
});

it('checks shared ancestors once per mounted read and rechecks after the page changes', () => {
  const count = 100;
  const turns = Array.from(
    { length: count },
    (_, i) => `<section data-turn-key="q${i}">
    <div data-user-message-bubble>Question</div>
    <div data-chatgpt-selection-message-id="a${i}">Answer</div>
  </section>`,
  ).join('');
  document.body.innerHTML = `<main><div id="list">${'<div>'.repeat(12)}${turns}${'</div>'.repeat(12)}</div></main>`;
  const reader = createChatGptConversationReader();
  const style = vi.spyOn(window, 'getComputedStyle');
  expect(reader.read().messages).toHaveLength(count * 2);
  // Three nodes per turn, plus the shared wrappers and the page controls.
  expect(style.mock.calls.length).toBeLessThan(count * 3 + 40);
  document.getElementById('list')?.setAttribute('style', 'display:none');
  expect(reader.read().messages).toHaveLength(0);
});

it('reads text directly from the original prompt and reply without cloning heading or control subtrees', () => {
  document.body.innerHTML = `<main><section data-turn-key="q">
    <div data-user-message-bubble>Question<button>Edit</button><span aria-label="foo"><button aria-busy aria-label="foo">File</button>foo</span></div>
    <div data-chatgpt-selection-message-id="a"><h4 data-conversation-role="assistant"><span>ChatGPT said:</span></h4><p>Answer</p><div data-markdown-copy="exclude">Extra</div><button>Copy</button></div>
  </section></main>`;
  const reader = createChatGptConversationReader();
  const { messages } = reader.read();
  const clone = vi.spyOn(Node.prototype, 'cloneNode');
  expect(reader.content(messages[0]).text).toBe('Question');
  const answer = reader.content(messages[1]);
  expect(answer.text).toBe('Answer');
  expect(answer.body).toBe(messages[1].host);
  expect(replyTextOf(messages[1].host)).toBe('AnswerExtraCopy');
  expect(clone).not.toHaveBeenCalled();
  expect(messages[1].host.querySelector('h4')?.textContent).toBe('ChatGPT said:');
});

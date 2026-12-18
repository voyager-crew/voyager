// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { noteGeminiTempChatRequested, readGeminiTurnConversationId } from '../gemini/pageReaders';
import { type GeminiHarness, createGeminiHarness } from './geminiHarness';
import { mountGeminiPage, stampGeminiTurn } from './geminiPageFixture';
import { untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;

const setVisibility = (value: DocumentVisibilityState) =>
  Object.defineProperty(document, 'visibilityState', { value, configurable: true });

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  setVisibility('visible');
});

afterEach(() => {
  noteGeminiTempChatRequested(false);
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const PROMPT = 'Reply with only PONG.';

const boxed = <T extends HTMLElement>(el: T): T => {
  el.getBoundingClientRect = () =>
    ({ width: 300, height: 24, top: 0, left: 0, right: 300, bottom: 24 }) as DOMRect;
  return el;
};

/** An older turn that Gemini hydrates above the ones on screen. */
function hydrateOlder(page: ReturnType<typeof mountGeminiPage>, text: string) {
  page.appendTurn({ userText: text, assistantText: 'Old reply', actions: true });
  page.historyEl.prepend(page.historyEl.lastElementChild!);
}

describe('composer.send while the person opens another chat', () => {
  it.each([
    ['/app', '/app/other-chat'],
    ['/gem/g1', '/gem/g1/other-chat'],
  ])('does not report the id the URL shows 350 ms before the turns (%s)', async (start, other) => {
    const page = mountGeminiPage({ route: start });
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ id: 'mine', userText: PROMPT });
      setTimeout(() => history.pushState({}, '', other), 500);
      setTimeout(() => {
        document.querySelector('#mine')!.remove();
        page.appendTurn({ id: 'other', userText: 'Something else', assistantText: 'Other' });
        stampGeminiTurn(document.querySelector('#other')!, 'other-chat');
      }, 850);
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: PROMPT });
    await vi.advanceTimersByTimeAsync(700);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(70_000);
    expect(bridge.outcome()).not.toMatchObject({ data: { conversationId: 'other-chat' } });
    expect(bridge.outcome()).toMatchObject({ ok: false, error: { code: 'send-unverified' } });
  });

  it('reports the id once Gemini stamps it on the sent turn', async () => {
    const page = mountGeminiPage({ route: '/app' });
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ id: 'mine', userText: PROMPT });
      setTimeout(() => history.pushState({}, '', '/app/own-chat'), 500);
      setTimeout(() => stampGeminiTurn(document.querySelector('#mine')!, 'own-chat'), 850);
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: PROMPT });
    await vi.advanceTimersByTimeAsync(700);
    expect(bridge.outcome()).toBeUndefined();
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: 'own-chat', userTurnKey: 'mine:user' },
    });
  });
});

describe('Gemini reply wait bound to the sent prompt', () => {
  it('fails when another chat opens before the reply mounts', async () => {
    const page = mountGeminiPage({ route: '/app', turns: [{ id: 'p', userText: PROMPT }] });
    bridge = createGeminiHarness();
    bridge.start('turns.waitReply', {
      conversationId: 'gemini-temp',
      afterUserTurnKey: 'gemini-user-0',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toBeUndefined();
    document.querySelector('#p')!.remove();
    page.appendTurn({ id: 'o', userText: 'Something else', assistantText: 'Other', actions: true });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'unverified', details: { reason: 'conversation-changed' } },
    });
  });

  /** Sends PROMPT into a saved chat whose turns have no native keys yet. */
  async function sendUnkeyed() {
    const page = mountGeminiPage({
      route: '/app/conv-s',
      turns: [{ userText: 'Earlier question', assistantText: 'Earlier reply', actions: true }],
    });
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ userText: PROMPT });
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: PROMPT });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: 'conv-s', userTurnKey: 'gemini-user-1' },
    });
    return page;
  }

  it('finds its prompt again when older turns hydrate above it, through to turns.read', async () => {
    const page = await sendUnkeyed();
    hydrateOlder(page, 'Oldest question');
    bridge.start('turns.waitReply', {
      conversationId: 'conv-s',
      afterUserTurnKey: 'gemini-user-1',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toBeUndefined();
    // Gemini re-renders our turn with its reply.
    page.historyEl.lastElementChild!.remove();
    page.appendTurn({ userText: PROMPT, assistantText: 'PONG', actions: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    const waited = bridge.outcome() as { ok: true; data: { assistantTurnKey: string } };
    expect(waited).toMatchObject({ ok: true, data: { assistantTurnKey: 'gemini-assistant-2' } });

    hydrateOlder(page, 'Even older question');
    bridge.start('turns.read', {
      conversationId: 'conv-s',
      assistantTurnKey: waited.data.assistantTurnKey,
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { markdown: 'PONG' } });
  });

  it('fails when its key names another prompt and its own is gone', async () => {
    const page = await sendUnkeyed();
    page.historyEl.lastElementChild!.remove();
    hydrateOlder(page, 'Oldest question');
    bridge.start('turns.waitReply', {
      conversationId: 'conv-s',
      afterUserTurnKey: 'gemini-user-1',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'unverified', details: { reason: 'prompt-changed' } },
    });
  });
});

describe('Gemini Temporary Chat that turns off while Send enables', () => {
  it('clears the prompt and never clicks Send', async () => {
    const page = mountGeminiPage({ route: '/app' });
    const live = document.createElement('button');
    live.setAttribute('aria-label', 'Turn on temporary chat');
    live.addEventListener('click', () =>
      live.setAttribute('aria-label', 'Turn off temporary chat'),
    );
    document.querySelector('temp-chat-button')!.replaceChildren(live);
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { evidence: { tempChat: true } } });

    // Send stays disabled for 1.5 s; Temporary Chat goes off after 1 s.
    Object.defineProperty(page.sendBtn, 'disabled', {
      configurable: true,
      get: () => page.sendBtn.hasAttribute('disabled'),
      set: () => {},
    });
    page.sendBtn.setAttribute('disabled', '');
    setTimeout(() => live.setAttribute('aria-label', 'Turn on temporary chat'), 1_000);
    setTimeout(() => page.sendBtn.removeAttribute('disabled'), 1_500);
    const clicks = page.events().clicks;
    bridge.start('composer.send', { text: PROMPT });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'mode-unavailable', details: { reason: 'temp-chat-unconfirmed' } },
    });
    expect(page.events().clicks).toBe(clicks);
    expect((page.editor.textContent ?? '').trim()).toBe('');
  });
});

describe('Gemini thinking panel beside its reply, paused', () => {
  function mountPausedThinking() {
    setVisibility('hidden');
    mountGeminiPage({
      route: '/app/conv-t',
      turns: [{ id: 'p', userText: 'Think first.', assistantText: 'Partial' }],
    });
    const reply = document.querySelector<HTMLElement>('#p model-response')!;
    const footer = document.createElement('div');
    footer.className = 'response-footer animated';
    reply.append(footer);
    // Angular: the panel is a sibling of the sole reply; thinking, but not growing.
    const thoughts = boxed(document.createElement('model-thoughts'));
    thoughts.setAttribute('data-thinking', 'true');
    thoughts.textContent = 'Thinking';
    reply.before(thoughts);
  }

  it('turns.read does not return the partial reply', async () => {
    mountPausedThinking();
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-t', latest: true });
    await vi.advanceTimersByTimeAsync(12_000);
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'unverified', details: { reason: 'still-generating' } },
    });
  });

  it('turns.waitReply keeps waiting', async () => {
    mountPausedThinking();
    bridge = createGeminiHarness();
    bridge.start('turns.waitReply', {
      conversationId: 'conv-t',
      afterUserTurnKey: 'p:user',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(8_000);
    expect(bridge.outcome()).toBeUndefined();
  });
});

describe('Gemini turn metadata', () => {
  const turnWith = (metadata: unknown): HTMLElement => {
    const turn = document.createElement('div');
    turn.className = 'conversation-container';
    turn.setAttribute('jslog', `1;BardVeMetadataKey:${btoa(JSON.stringify(metadata))}`);
    return turn;
  };

  it.each([
    ['a response id that is not r_', [['x_1', 'c_abc']]],
    ['a conversation id with other characters', [['r_1', 'c_ab cd']]],
    ['an empty conversation id', [['r_1', 'c_']]],
    ['an unnested entry', ['r_1', 'c_abc']],
    ['a non-string response id', [[1, 'c_abc']]],
  ])('gives no proof for %s', (_label, metadata) => {
    expect(readGeminiTurnConversationId(turnWith(metadata))).toBeNull();
  });

  it('reads the conversation id from the expected shape', () => {
    expect(readGeminiTurnConversationId(turnWith([['r_1', 'c_abc', null, null, 1]]))).toBe('abc');
  });
});

describe('Gemini Temporary Chat toggle with a generic label', () => {
  async function requestTempChat() {
    const page = mountGeminiPage({ route: '/app' });
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { evidence: { tempChat: true } } });
    return page;
  }

  it('refuses to send once the toggle shows aria-pressed="false"', async () => {
    const page = await requestTempChat();
    const toggle = document.querySelector('temp-chat-button button')!;
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    // Gemini hydrates the page and Temporary Chat is off; the label never changes.
    toggle.setAttribute('aria-pressed', 'false');
    const clicks = page.events().clicks;
    bridge.start('composer.send', { text: PROMPT });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'mode-unavailable', details: { reason: 'temp-chat-unconfirmed' } },
    });
    expect(page.events().clicks).toBe(clicks);
  });

  it('refuses to send when nothing on the page says Temporary Chat is on', async () => {
    const page = await requestTempChat();
    document.querySelector('temp-chat-button')!.remove();
    const clicks = page.events().clicks;
    bridge.start('composer.send', { text: PROMPT });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'mode-unavailable', details: { reason: 'temp-chat-unconfirmed' } },
    });
    expect(page.events().clicks).toBe(clicks);
    expect((page.editor.textContent ?? '').trim()).toBe('');
  });
});

describe('Gemini --chat with the same prompt twice', () => {
  it.each([
    ['', false],
    [' with older history hydrating above', true],
  ])('turns.read waits for the remounting reply%s', async (_label, hydrate) => {
    const page = mountGeminiPage({
      route: '/app/conv-c',
      turns: [{ id: 'c1', userText: 'Continue', assistantText: 'First answer', actions: true }],
    });
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ id: 'c2', userText: 'Continue' });
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: 'Continue' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { userTurnKey: 'c2:user' } });

    bridge.start('turns.waitReply', {
      conversationId: 'conv-c',
      afterUserTurnKey: 'c2:user',
      stableMs: 200,
    });
    document.querySelector('#c2')!.remove();
    page.appendTurn({
      id: 'c2',
      userText: 'Continue',
      assistantText: 'Second answer',
      actions: true,
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'c2:assistant' },
    });

    if (hydrate) hydrateOlder(page, 'Older history');
    // The current turn remounts for 300 ms just as turns.read starts.
    document.querySelector('#c2')!.remove();
    setTimeout(
      () =>
        page.appendTurn({
          id: 'c2',
          userText: 'Continue',
          assistantText: 'Second answer',
          actions: true,
        }),
      300,
    );
    bridge.start('turns.read', { conversationId: 'conv-c', assistantTurnKey: 'c2:assistant' });
    await vi.advanceTimersByTimeAsync(1_000);
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { markdown: 'Second answer' } });
  });
});

describe('Gemini thinking host around its thoughts content', () => {
  function mountThinkingHost(sibling: boolean) {
    setVisibility('hidden');
    mountGeminiPage({
      route: '/app/conv-h',
      turns: [{ id: 'p', userText: 'Think first.', assistantText: 'Partial' }],
    });
    const reply = document.querySelector<HTMLElement>('#p model-response')!;
    const footer = document.createElement('div');
    footer.className = 'response-footer animated';
    reply.append(footer);
    // The flag sits on the host; Gemini's text sits in `.thoughts-content` inside it.
    const host = boxed(document.createElement('model-thoughts'));
    host.setAttribute('data-thinking', 'true');
    const content = boxed(document.createElement('div'));
    content.className = 'thoughts-content';
    content.setAttribute('data-test-id', 'thoughts-content');
    content.textContent = 'Thinking';
    host.append(content);
    if (sibling) reply.before(host);
    else reply.prepend(host);
  }

  it.each([
    ['beside the reply', true],
    ['inside the reply', false],
  ])('turns.read does not return the partial reply with the host %s', async (_label, sibling) => {
    mountThinkingHost(sibling);
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-h', latest: true });
    await vi.advanceTimersByTimeAsync(12_000);
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'unverified', details: { reason: 'still-generating' } },
    });
  });
});

describe('composer.send when Gemini swaps the pending turn key', () => {
  it('follows the new native key at the same place', async () => {
    const page = mountGeminiPage({ route: '/app' });
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ id: 'k1', userText: PROMPT });
      setTimeout(() => {
        const turn = document.querySelector('#k1')!;
        turn.id = 'k2';
        history.pushState({}, '', '/app/conv-k');
        stampGeminiTurn(turn, 'conv-k');
      }, 500);
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: PROMPT });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: 'conv-k', userTurnKey: 'k2:user' },
    });
  });
});

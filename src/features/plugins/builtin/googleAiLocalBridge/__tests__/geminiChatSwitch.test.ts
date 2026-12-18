// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { noteGeminiTempChatRequested } from '../gemini/pageReaders';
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

const boxed = <T extends HTMLElement>(el: T): T => {
  el.getBoundingClientRect = () =>
    ({ width: 300, height: 24, top: 0, left: 0, right: 300, bottom: 24 }) as DOMRect;
  return el;
};

function startWait(afterUserTurnKey: string) {
  bridge = createGeminiHarness();
  bridge.start('turns.waitReply', {
    conversationId: 'gemini-temp',
    afterUserTurnKey,
    stableMs: 200,
  });
}

/** Another saved chat opens: its turns replace ours, carrying its own conversation id. */
function openOtherChat(page: ReturnType<typeof mountGeminiPage>, id: string) {
  document.querySelector('#p')?.remove();
  page.appendTurn({ id: 'other', userText: 'Something else', assistantText: 'Other reply' });
  stampGeminiTurn(document.querySelector('#other model-response')!, id);
}

describe('Gemini placeholder wait when the tab switches chats', () => {
  it.each([
    ['/app', '/app/other-chat'],
    ['/gem/g1', '/gem/g1/other-chat'],
  ])('hands back no id when the URL changes 350 ms before the turns (%s)', async (start, other) => {
    const page = mountGeminiPage({
      route: start,
      turns: [{ id: 'p', userText: 'Reply with only PONG.', assistantText: 'PONG', actions: true }],
    });
    startWait('gemini-user-0');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toBeUndefined();
    history.pushState({}, '', other);
    await vi.advanceTimersByTimeAsync(350);
    openOtherChat(page, 'other-chat');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
    expect(bridge.outcome()).not.toHaveProperty('data.conversation');
  });

  it('fails instead of returning another chat reply when the switch comes mid-stream', async () => {
    const page = mountGeminiPage({
      route: '/app',
      turns: [{ id: 'p', userText: 'Reply with only PONG.', assistantText: 'PO' }],
    });
    page.setStopMode(true);
    startWait('gemini-user-0');
    await vi.advanceTimersByTimeAsync(1_000);
    page.setStopMode(false);
    openOtherChat(page, 'other-chat');
    history.pushState({}, '', '/app/other-chat');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'unverified', details: { reason: 'conversation-changed' } },
    });
  });

  it('follows its own reply when Gemini re-renders the turn as the id lands', async () => {
    const page = mountGeminiPage({
      route: '/app',
      turns: [{ id: 'p', userText: 'Reply with only PONG.', assistantText: 'PO' }],
    });
    page.setStopMode(true);
    startWait('gemini-user-0');
    await vi.advanceTimersByTimeAsync(1_000);
    // Live Gemini replaces the pending turn with the saved one, stamped with its id.
    document.querySelector('#p')!.remove();
    page.appendTurn({ id: 'p2', userText: 'Reply with only PONG.', assistantText: 'PONG' });
    stampGeminiTurn(document.querySelector('#p2 model-response')!, 'own-chat');
    history.pushState({}, '', '/app/own-chat');
    page.setStopMode(false);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversation: { conversationId: 'own-chat' } },
    });
  });
});

describe('Gemini Temporary Chat that turns off before the send', () => {
  it('fails before inserting the prompt', async () => {
    const page = mountGeminiPage({ route: '/app' });
    const chatWindow = document.createElement('chat-window');
    document.body.append(chatWindow);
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
    // Gemini reloads the page state and Temporary Chat is off again.
    live.setAttribute('aria-label', 'Turn on temporary chat');
    bridge.start('composer.send', { text: 'Reply with only PONG.' });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'mode-unavailable', details: { reason: 'temp-chat-unconfirmed' } },
    });
    expect((page.editor.textContent ?? '').trim()).toBe('');
  });
});

describe('Gemini thoughts panel beside its reply', () => {
  function mountWithSiblingThoughts() {
    setVisibility('hidden');
    mountGeminiPage({
      route: '/app/conv-t',
      turns: [{ id: 'p', userText: 'Think first.', assistantText: 'Partial' }],
    });
    const reply = document.querySelector<HTMLElement>('#p model-response')!;
    const content = boxed(reply.querySelector<HTMLElement>('message-content')!);
    content.className = 'markdown markdown-main-panel';
    content.setAttribute('aria-busy', 'true');
    const footer = document.createElement('div');
    footer.className = 'response-footer animated';
    reply.append(footer);
    // Angular: the panel is a sibling of the sole reply, inside the turn's container.
    const thoughts = boxed(document.createElement('model-thoughts'));
    thoughts.textContent = 'Thinking';
    reply.before(thoughts);
    setInterval(() => thoughts.append(' more'), 200);
  }

  it('turns.read sees the thoughts still growing', async () => {
    mountWithSiblingThoughts();
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-t', latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'unverified', details: { reason: 'still-generating' } },
    });
  });

  it('turns.waitReply keeps waiting while they grow', async () => {
    mountWithSiblingThoughts();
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

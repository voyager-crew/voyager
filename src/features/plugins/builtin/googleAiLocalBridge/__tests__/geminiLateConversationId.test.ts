// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  geminiConversationMatches,
  isGeminiTempChatRequested,
  noteGeminiTempChatRequested,
} from '../gemini/pageReaders';
import { type GeminiHarness, createGeminiHarness } from './geminiHarness';
import { mountGeminiPage, stampGeminiTurn } from './geminiPageFixture';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', {
    value: 'visible',
    configurable: true,
  });
});

afterEach(() => {
  noteGeminiTempChatRequested(false);
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A finished reply under the turn's user prompt, on a route with no chat id yet. */
function mountFinishedReply(route: string, timeoutMs?: number) {
  const page = mountGeminiPage({
    route,
    turns: [
      {
        id: 'late',
        userText: 'Reply with only PONG.',
        assistantText: 'PONG',
        actions: true,
      },
    ],
  });
  bridge = createGeminiHarness();
  bridge.start('turns.waitReply', {
    conversationId: 'gemini-temp',
    afterUserTurnKey: 'late:user',
    stableMs: 200,
    ...(timeoutMs ? { timeoutMs } : {}),
  });
  return page;
}

describe('Gemini placeholder id for a chat that gets its id late', () => {
  it('matches a Gem chat before and after it gets its id', () => {
    expect(geminiConversationMatches('gemini-temp', '/gem/g1')).toBe(true);
    expect(geminiConversationMatches('gemini-temp', '/gem/g1/c1')).toBe(true);
    expect(geminiConversationMatches('gemini-temp', '/u/1/gem/g1/c1')).toBe(true);
    expect(geminiConversationMatches('c1', '/gem/g1/c1')).toBe(true);
    expect(geminiConversationMatches('c2', '/gem/g1/c1')).toBe(false);
  });

  it('turns.waitReply hands back a Gem chat id that lands after the send', async () => {
    mountFinishedReply('/gem/g1');
    setTimeout(() => {
      history.pushState({}, '', '/gem/g1/gem-conv');
      stampGeminiTurn(document.querySelector('#late model-response')!, 'gem-conv');
    }, 300);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        assistantTurnKey: 'late:assistant',
        conversation: { conversationId: 'gem-conv' },
      },
    });
  });

  it('turns.waitReply waits after the reply for a saved chat id that lands late', async () => {
    mountFinishedReply('/app');
    setTimeout(() => {
      history.pushState({}, '', '/app/after-reply');
      stampGeminiTurn(document.querySelector('#late model-response')!, 'after-reply');
    }, 4_000);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversation: { conversationId: 'after-reply' } },
    });
  });

  it('turns.waitReply does not wait for an id in a Temporary Chat', async () => {
    const page = mountFinishedReply('/app');
    document.querySelector<HTMLButtonElement>('temp-chat-button button')!.click();
    expect(page.isTempChatActive()).toBe(true);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { status: 'complete' },
    });
    expect(bridge.outcome()).not.toHaveProperty('data.conversation');
  });
});

describe('Gemini Temporary Chat request does not outlive the temp chat', () => {
  it('is vetoed when the page offers to turn Temporary Chat on', () => {
    mountGeminiPage({ route: '/app' });
    noteGeminiTempChatRequested(true);
    document.querySelector('temp-chat-button button')!.setAttribute('aria-pressed', 'true');
    expect(isGeminiTempChatRequested()).toBe(true);
    const offer = document.createElement('button');
    offer.setAttribute('aria-label', 'Turn on temporary chat');
    document.querySelector('temp-chat-button')!.replaceChildren(offer);
    expect(isGeminiTempChatRequested()).toBe(false);
  });

  it('is cleared once turns.waitReply hands back a saved id', async () => {
    noteGeminiTempChatRequested(true);
    mountFinishedReply('/app');
    document.querySelector('temp-chat-button')!.remove();
    history.pushState({}, '', '/app/saved');
    stampGeminiTurn(document.querySelector('#late model-response')!, 'saved');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversation: { conversationId: 'saved' } },
    });
    expect(isGeminiTempChatRequested()).toBe(false);
  });

  it('stops a send into a saved chat rather than saving a private prompt', async () => {
    const page = mountGeminiPage({
      route: '/app/old-chat',
      turns: [{ userText: 'Earlier', assistantText: 'Earlier reply' }],
    });
    noteGeminiTempChatRequested(true);
    document.querySelector('temp-chat-button')!.remove();
    page.setSendHandler(() => {
      const promptText = (page.editor.textContent ?? '').trim();
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ id: 'again', userText: promptText });
    });
    bridge = createGeminiHarness();
    const clicks = page.events().clicks;
    bridge.start('composer.send', { text: 'Reply with only PONG.' });
    await vi.advanceTimersByTimeAsync(3_000);
    // Nothing on the page says Temporary Chat is on; conversation.ready clears a stale request.
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'mode-unavailable', details: { reason: 'temp-chat-unconfirmed' } },
    });
    expect(page.events().clicks).toBe(clicks);
  });
});

describe('Gemini late chat id hand-back limits', () => {
  it('gives up after 15 s and returns the reply without an id', async () => {
    mountFinishedReply('/app');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
    expect(bridge.outcome()).not.toHaveProperty('data.conversation');
  });

  it('stays within the caller timeout', async () => {
    mountFinishedReply('/app', 4_000);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
    expect(bridge.outcome()).not.toHaveProperty('data.conversation');
  });

  it('does not hand back the id of another page the person opened', async () => {
    mountFinishedReply('/app');
    await vi.advanceTimersByTimeAsync(2_000);
    history.pushState({}, '', '/notebook/nb-other');
    await vi.advanceTimersByTimeAsync(16_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
    expect(bridge.outcome()).not.toHaveProperty('data.conversation');
  });

  it('stops waiting once the tab leaves the chat', async () => {
    mountFinishedReply('/app');
    await vi.advanceTimersByTimeAsync(1_000);
    history.pushState({}, '', '/gem/g9/other-chat');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
    expect(bridge.outcome()).not.toHaveProperty('data.conversation');
  });

  it('takes only an id under the Gem the chat started on', async () => {
    mountFinishedReply('/gem/g1');
    setTimeout(() => history.pushState({}, '', '/gem/g2/other-chat'), 300);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
    expect(bridge.outcome()).not.toHaveProperty('data.conversation');
  });
});

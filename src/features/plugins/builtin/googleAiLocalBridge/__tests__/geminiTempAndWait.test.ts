// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  GEMINI_TEMP_CONVERSATION_ID,
  geminiConversationMatches,
  noteGeminiTempChatRequested,
} from '../gemini/pageReaders';
import { type GeminiHarness, createGeminiHarness } from './geminiHarness';
import { mountGeminiPage, stampGeminiTurn } from './geminiPageFixture';
import { untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  noteGeminiTempChatRequested(false);
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Gemini bridge ops: temporary chat & turns.waitReply edge cases', () => {
  // Live Chrome: a normal new chat can stay on /app for several seconds after its user turn.
  function sendNormalChat(idAfterMs: number | null) {
    const page = mountGeminiPage({ route: '/app' });
    page.setSendHandler(() => {
      const promptText = (page.editor.textContent ?? '').trim();
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ id: 'slow-t1', userText: promptText });
      if (idAfterMs !== null)
        setTimeout(() => {
          history.pushState({}, '', '/app/slow-conv');
          stampGeminiTurn(document.getElementById('slow-t1')!, 'slow-conv');
        }, idAfterMs);
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: 'Reply with only PONG.' });
  }

  it('composer.send refuses a requested Temporary Chat once no page marker says it is on', async () => {
    const page = mountGeminiPage({ route: '/app' });
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { evidence: { tempChat: true } } });
    // Gemini's pressed Temporary Chat button is not on every UI.
    document.querySelector('temp-chat-button')!.remove();
    page.setSendHandler(() => {
      const promptText = (page.editor.textContent ?? '').trim();
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ id: 'temp-intent', userText: promptText });
    });
    const clicks = page.events().clicks;
    bridge.start('composer.send', { text: 'Temp by intent' });
    await vi.advanceTimersByTimeAsync(4_500);
    // A private prompt must not reach a saved chat on a guess.
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'mode-unavailable', details: { reason: 'temp-chat-unconfirmed' } },
    });
    expect(page.events().clicks).toBe(clicks);
  });

  it('composer.send waits for a slow conversation id instead of calling a normal chat temporary', async () => {
    sendNormalChat(6_000);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toEqual({
      ok: true,
      data: {
        conversationId: 'slow-conv',
        url: expect.stringContaining('/app/slow-conv'),
        userTurnKey: 'slow-t1:user',
      },
    });
  });

  it('composer.send reports a placeholder near the end of its budget and turns.waitReply hands back the real id', async () => {
    // Live Chrome, background tab: a code-block reply got /app/<id> after the send's lease.
    sendNormalChat(null);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: 'gemini-temp', userTurnKey: 'slow-t1:user', ephemeral: true },
    });

    history.pushState({}, '', '/app/late-conv');
    const turn = document.querySelector('#slow-t1')!;
    const reply = document.createElement('model-response');
    reply.innerHTML =
      '<message-content><p>PONG</p></message-content><message-actions><button aria-label="复制"></button></message-actions>';
    turn.append(reply);
    stampGeminiTurn(reply, 'late-conv');
    bridge.start('turns.waitReply', {
      conversationId: 'gemini-temp',
      afterUserTurnKey: 'slow-t1:user',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        assistantTurnKey: 'slow-t1:assistant',
        conversation: {
          conversationId: 'late-conv',
          url: expect.stringContaining('/app/late-conv'),
        },
      },
    });
  });

  it('composer.send, turns.waitReply, and turns.read support Temporary Chat staying on /app with gemini-temp', async () => {
    const page = mountGeminiPage({ route: '/app' });
    document.querySelector<HTMLButtonElement>('temp-chat-button button')!.click();
    expect(page.isTempChatActive()).toBe(true);
    page.setSendHandler(() => {
      const promptText = (page.editor.textContent ?? '').trim();
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      // Temp chat stays at /app without pushing /app/<id>
      setTimeout(() => {
        page.appendTurn({ id: 'temp-t1', userText: promptText });
      }, 50);
    });

    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: 'Temp chat hello' });
    await vi.advanceTimersByTimeAsync(4_500);
    expect(bridge.outcome()).toEqual({
      ok: true,
      data: {
        conversationId: 'gemini-temp',
        url: expect.stringContaining('/app'),
        userTurnKey: 'temp-t1:user',
        ephemeral: true,
      },
    });

    bridge.start('turns.waitReply', {
      conversationId: 'gemini-temp',
      afterUserTurnKey: 'temp-t1:user',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(400);
    expect(bridge.outcome()).toBeUndefined();

    const turnEl = page.historyEl.querySelector('#temp-t1')!;
    const mr = document.createElement('model-response');
    mr.innerHTML = `<structured-content-container class="model-response-text"><message-content><p>Temporary reply ready.</p></message-content></structured-content-container><message-actions><button aria-label="复制"></button></message-actions>`;
    turnEl.appendChild(mr);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'temp-t1:assistant', status: 'complete' },
    });

    bridge.start('turns.read', {
      conversationId: 'gemini-temp',
      assistantTurnKey: 'temp-t1:assistant',
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        turnKey: 'temp-t1:assistant',
        markdown: 'Temporary reply ready.',
      },
    });
  });

  it('waits for Task answer content and excludes surrounding status chrome from markdown', async () => {
    mountGeminiPage({
      route: '/app/conv-task',
      includeModeButtons: false,
      turns: [{ id: 'task-turn', userText: 'Explain this', assistantText: '' }],
    });
    const response = document.querySelector('model-response')!;
    const status = document.createElement('div');
    status.className = 'markdown';
    status.textContent = '确认了任务就绪状态。';
    response.prepend(status);

    bridge = createGeminiHarness();
    bridge.start('turns.waitReply', {
      conversationId: 'conv-task',
      afterUserTurnKey: 'task-turn:user',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(1_200);
    expect(bridge.outcome()).toBeUndefined();

    response.querySelector('message-content p')!.textContent = 'Task answer.';
    status.textContent = '已完成';
    await vi.advanceTimersByTimeAsync(1_200);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'task-turn:assistant', status: 'complete' },
    });

    bridge.start('turns.read', { conversationId: 'conv-task', latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { turnKey: 'task-turn:assistant', markdown: 'Task answer.' },
    });
  });

  it('turns.waitReply ignores idle chat-loading-animation and composer.send waits for /app/<id> past 500ms stop button', async () => {
    // (a) Permanently mounted chat-loading-animation must NOT block turns.waitReply
    const idlePage = mountGeminiPage({
      route: '/app/conv-idle-wait',
      turns: [
        {
          id: 'r-wait-idle',
          userText: 'Ping',
          assistantText: 'Pong!',
          loading: true,
          actions: true,
        },
      ],
    });
    idlePage.setStopMode(false);
    bridge = createGeminiHarness();
    bridge.start('turns.waitReply', {
      conversationId: 'conv-idle-wait',
      afterUserTurnKey: 'r-wait-idle:user',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(1_200);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'r-wait-idle:assistant', status: 'complete' },
    });

    // (b) Regular chat with stop button visible at 500ms waits up to 4s for /app/<id> instead of returning gemini-temp
    const page = mountGeminiPage({ route: '/app' });
    page.setSendHandler(() => {
      const promptText = (page.editor.textContent ?? '').trim();
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.setStopMode(true);
      page.appendTurn({ id: 'slow-turn', userText: promptText });
      setTimeout(() => {
        history.pushState({}, '', '/app/conv-slow-real-id');
        stampGeminiTurn(document.getElementById('slow-turn')!, 'conv-slow-real-id');
      }, 2_200);
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: 'Slow URL regular chat' });
    await vi.advanceTimersByTimeAsync(1_800);
    expect(bridge.outcome()).toBeUndefined();

    await vi.advanceTimersByTimeAsync(800);
    expect(bridge.outcome()).toEqual({
      ok: true,
      data: {
        conversationId: 'conv-slow-real-id',
        url: expect.stringContaining('/app/conv-slow-real-id'),
        userTurnKey: 'slow-turn:user',
      },
    });

    // (c) geminiConversationMatches for gemini-temp tolerates /app, /temp, and /app/<id>
    expect(geminiConversationMatches(GEMINI_TEMP_CONVERSATION_ID, '/app')).toBe(true);
    expect(geminiConversationMatches(GEMINI_TEMP_CONVERSATION_ID, '/temp')).toBe(true);
    expect(geminiConversationMatches(GEMINI_TEMP_CONVERSATION_ID, '/app/conv-slow-real-id')).toBe(
      true,
    );
    expect(geminiConversationMatches(GEMINI_TEMP_CONVERSATION_ID, '/notebook/nb-1')).toBe(false);
  });
});

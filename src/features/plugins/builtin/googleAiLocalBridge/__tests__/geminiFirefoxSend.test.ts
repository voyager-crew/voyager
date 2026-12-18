// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as userEvent from '@/core/utils/userEvent';

import { type GeminiHarness, createGeminiHarness } from './geminiHarness';
import { mountGeminiPage, stampGeminiTurn } from './geminiPageFixture';
import { untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;
let restoreExecCommand: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  restoreExecCommand?.();
  restoreExecCommand = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const PROMPT = 'Reply with exactly: PING';
const CHAT = 'saved-chat';
const HISTORY_DELAY_MS = 100;

/** Firefox: `execCommand('insertText')` fires a trusted `beforeinput` on the editor. */
function fireTrustedBeforeInput(editor: HTMLElement): void {
  const original = document.execCommand;
  const isUserEvent = vi.mocked(userEvent.isUserEvent);
  document.execCommand = ((command: string, ui?: boolean, value?: string) => {
    if (command === 'insertText' && value) {
      isUserEvent.mockReturnValueOnce(true);
      editor.dispatchEvent(
        new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText', data: value }),
      );
    }
    return original.call(document, command, ui, value);
  }) as typeof document.execCommand;
  restoreExecCommand = () => {
    document.execCommand = original;
  };
}

/** A saved chat whose route is set before Gemini renders its history. */
function mountLoadingChat() {
  const page = mountGeminiPage({ route: `/app/${CHAT}` });
  fireTrustedBeforeInput(page.editor);
  return page;
}

type Page = ReturnType<typeof mountGeminiPage>;

function loadHistory(page: Page, owner = CHAT): void {
  page.appendTurn({ id: 'old', userText: PROMPT, assistantText: 'Old answer', actions: true });
  stampGeminiTurn(document.querySelector('#old')!, owner);
}

function replyAfter(page: Page, ms: number, owner = CHAT): void {
  page.setSendHandler(() => {
    page.editor.textContent = '';
    page.editor.classList.add('ql-blank');
    page.sendBtn.disabled = true;
    page.appendTurn({ id: 'new', userText: PROMPT });
    stampGeminiTurn(document.querySelector('#new')!, owner);
    setTimeout(() => {
      document.querySelector('#new')!.remove();
      page.appendTurn({ id: 'new', userText: PROMPT, assistantText: 'New answer', actions: true });
      stampGeminiTurn(document.querySelector('#new')!, owner);
    }, ms);
  });
}

describe('composer.send on Firefox', () => {
  it('ignores the trusted beforeinput that document.execCommand fires', async () => {
    const page = mountGeminiPage({ route: '/app' });
    fireTrustedBeforeInput(page.editor);
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: 'Firefox execCommand prompt' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toEqual({
      ok: true,
      data: expect.objectContaining({ conversationId: expect.any(String) }),
    });
  });
});

describe('composer.send into a saved chat whose history loads late', () => {
  it('waits for the history, then the reply is the new answer, not the old one', async () => {
    // Live Gemini: neither the hydrated turns nor the pending one carry a native key yet.
    const page = mountLoadingChat();
    setTimeout(() => {
      page.appendTurn({ userText: PROMPT, assistantText: 'Old answer', actions: true });
      page.historyEl.prepend(page.historyEl.lastElementChild!);
    }, HISTORY_DELAY_MS);
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ userText: PROMPT });
      setTimeout(() => {
        page.historyEl.lastElementChild!.remove();
        page.appendTurn({ userText: PROMPT, assistantText: 'New answer', actions: true });
      }, 3_000);
    });
    bridge = createGeminiHarness();

    bridge.start('composer.send', { text: PROMPT, expect: { conversationId: CHAT } });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { conversationId: CHAT } });
    const { userTurnKey } = (bridge.outcome() as { data: { userTurnKey: string } }).data;

    bridge.start('turns.waitReply', {
      conversationId: CHAT,
      afterUserTurnKey: userTurnKey,
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(1_500);
    expect(bridge.outcome()).toBeUndefined();
    await untilSettled(() => Boolean(bridge.outcome()));
    const waited = bridge.outcome() as { ok: true; data: { assistantTurnKey: string } };
    expect(waited).toMatchObject({ ok: true });

    bridge.start('turns.read', {
      conversationId: CHAT,
      assistantTurnKey: waited.data.assistantTurnKey,
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { markdown: 'New answer' } });
  });

  it('fails before typing when the history never loads', async () => {
    const page = mountLoadingChat();
    replyAfter(page, 3_000);
    bridge = createGeminiHarness();

    bridge.start('composer.send', { text: PROMPT, expect: { conversationId: CHAT } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'unverified', details: { reason: 'conversation-not-loaded' } },
    });
    expect(page.events()).toEqual({ execCommand: 0, clicks: 0 });
  });
});

describe('composer.send while Gemini shows its history load', () => {
  it('waits for the progress bar in the chat area to go', async () => {
    const page = mountLoadingChat();
    loadHistory(page);
    const chatWindow = document.createElement('chat-window');
    const bar = document.createElement('mat-progress-bar');
    chatWindow.appendChild(bar);
    document.body.appendChild(chatWindow);
    replyAfter(page, 3_000);
    bridge = createGeminiHarness();

    bridge.start('composer.send', { text: PROMPT, expect: { conversationId: CHAT } });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(page.events().clicks).toBe(0);
    bar.remove();
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { userTurnKey: 'new:user' } });
  });
});

describe('composer.send when turn metadata names another chat', () => {
  it('does not send into history stamped for another chat', async () => {
    const page = mountLoadingChat();
    loadHistory(page, 'other-chat');
    replyAfter(page, 3_000);
    bridge = createGeminiHarness();

    bridge.start('composer.send', { text: PROMPT, expect: { conversationId: CHAT } });
    await vi.advanceTimersByTimeAsync(25_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: {
        code: 'unverified',
        details: { reason: 'conversation-mismatch', expected: CHAT, actual: 'other-chat' },
      },
    });
    expect(page.events()).toEqual({ execCommand: 0, clicks: 0 });
  });

  it('does not trust the URL when the sent turn is stamped for another chat', async () => {
    const page = mountLoadingChat();
    loadHistory(page);
    replyAfter(page, 3_000, 'other-chat');
    bridge = createGeminiHarness();

    bridge.start('composer.send', { text: PROMPT, expect: { conversationId: CHAT } });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).not.toMatchObject({ ok: true });
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: {
        code: 'send-unverified',
        details: { reason: 'conversation-mismatch', turnConversationId: 'other-chat' },
      },
    });
  });
});

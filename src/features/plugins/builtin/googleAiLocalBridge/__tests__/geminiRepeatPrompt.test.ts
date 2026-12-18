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
type Page = ReturnType<typeof mountGeminiPage>;

/** Firefox: a trusted `beforeinput` on insert; `afterInsert` runs once the text is in. */
function onInsert(editor: HTMLElement, afterInsert: () => void): void {
  const original = document.execCommand;
  const isUserEvent = vi.mocked(userEvent.isUserEvent);
  let done = false;
  document.execCommand = ((command: string, ui?: boolean, value?: string) => {
    if (command === 'insertText' && value) {
      isUserEvent.mockReturnValueOnce(true);
      editor.dispatchEvent(
        new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText', data: value }),
      );
    }
    const result = original.call(document, command, ui, value);
    if (command === 'insertText' && value && !done) {
      done = true;
      afterInsert();
    }
    return result;
  }) as typeof document.execCommand;
  restoreExecCommand = () => {
    document.execCommand = original;
  };
}

/** The new prompt mounts 20 ms after the click; its reply 3 s later. */
function replyLater(page: Page): void {
  page.setSendHandler(() => {
    page.editor.textContent = '';
    page.editor.classList.add('ql-blank');
    page.sendBtn.disabled = true;
    setTimeout(() => page.appendTurn({ userText: PROMPT }), 20);
    setTimeout(() => {
      page.historyEl.lastElementChild!.remove();
      page.appendTurn({ userText: PROMPT, assistantText: 'New answer', actions: true });
    }, 3_000);
  });
}

describe('composer.send of a prompt the chat already holds', () => {
  it('does not take the earlier turn as ours when older history shifts it', async () => {
    const page = mountGeminiPage({
      route: '/app/saved-chat',
      turns: [{ userText: PROMPT, assistantText: 'Old answer', actions: true }],
    });
    onInsert(page.editor, () => {
      page.appendTurn({ userText: 'Older question', assistantText: 'Older', actions: true });
      page.historyEl.prepend(page.historyEl.lastElementChild!);
    });
    replyLater(page);
    bridge = createGeminiHarness();

    bridge.start('composer.send', { text: PROMPT, expect: { conversationId: 'saved-chat' } });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { userTurnKey: 'gemini-user-2' } });

    bridge.start('turns.waitReply', {
      conversationId: 'saved-chat',
      afterUserTurnKey: 'gemini-user-2',
      stableMs: 200,
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    const waited = bridge.outcome() as { ok: true; data: { assistantTurnKey: string } };
    expect(waited).toMatchObject({ ok: true });

    bridge.start('turns.read', {
      conversationId: 'saved-chat',
      assistantTurnKey: waited.data.assistantTurnKey,
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { markdown: 'New answer' } });
  });
});

describe('composer.send outside a saved chat', () => {
  it('sends the first prompt of a notebook without waiting for history', async () => {
    const page = mountGeminiPage({ route: '/notebook/3f2a9c1e-8b7d-4e21-9a6f-0c5d2e1b4a77' });
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ id: 'nb-first', userText: PROMPT });
    });
    bridge = createGeminiHarness();

    bridge.start('composer.send', { text: PROMPT });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(page.events().clicks).toBe(1);
    expect(bridge.outcome()).not.toMatchObject({
      error: { details: { reason: 'conversation-not-loaded' } },
    });
  });
});

describe('composer.send into a saved chat with only a prompt', () => {
  it('counts a user turn Gemini stamped for this chat as its history', async () => {
    const page = mountGeminiPage({
      route: '/app/saved-chat',
      turns: [{ id: 'unanswered', userText: 'A prompt that got no reply' }],
    });
    stampGeminiTurn(document.querySelector('#unanswered')!, 'saved-chat');
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      page.appendTurn({ id: 'mine', userText: PROMPT });
    });
    bridge = createGeminiHarness();

    bridge.start('composer.send', { text: PROMPT, expect: { conversationId: 'saved-chat' } });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { userTurnKey: 'mine:user' } });
  });
});

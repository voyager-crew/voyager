// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { noteGeminiTempChatRequested } from '../gemini/pageReaders';
import { type GeminiHarness, createGeminiHarness, errorCode } from './geminiHarness';
import { mountGeminiPage, mountLoggedOutGeminiPage } from './geminiPageFixture';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  noteGeminiTempChatRequested(false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Gemini bridge ops: conversation.ready', () => {
  it('conversation.ready detects login-required and activates Temporary Chat', async () => {
    mountLoggedOutGeminiPage();
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat' });
    await vi.advanceTimersByTimeAsync(100);
    expect(errorCode(bridge.outcome())).toBe('login-required');

    const page = mountGeminiPage({ mode: 'task' });
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
    await vi.advanceTimersByTimeAsync(500);
    const outcome = bridge.outcome();
    expect(outcome).toMatchObject({
      ok: true,
      data: {
        loggedIn: true,
        mode: 'chat',
        conversationId: null,
        evidence: { tempChat: true },
      },
    });
    expect(page.isTempChatActive()).toBe(true);
  });

  it('conversation.ready defaults to Chat on a new page and switches Task to Chat', async () => {
    const chatPage = mountGeminiPage();
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', {});
    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        mode: 'chat',
        evidence: { tempChat: false, modeSwitcherPresent: true },
      },
    });
    const chatOutcome = bridge.outcome();
    if (chatOutcome?.ok) expect(chatOutcome.data).not.toHaveProperty('switchedMode');
    expect(chatPage.events().clicks).toBe(0);

    mountGeminiPage({ mode: 'task' });
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', {});
    await vi.advanceTimersByTimeAsync(500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        mode: 'chat',
        switchedMode: { from: 'task', to: 'chat' },
        evidence: { tempChat: false, modeSwitcherPresent: true },
      },
    });
  });

  it('conversation.ready waits for delayed mode switcher hydration when ensureMode is task', async () => {
    mountGeminiPage();
    const switcher = document.querySelector('gem-segmented-button-row')!;
    switcher.remove();
    setTimeout(() => document.body.appendChild(switcher), 1_200);

    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'task' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        mode: 'task',
        switchedMode: { from: 'chat', to: 'task' },
        evidence: { tempChat: false, modeSwitcherPresent: true },
      },
    });
  });

  it.each([undefined, 'chat', 'task'] as const)(
    'conversation.ready handles a missing switcher (ensureMode: %s)',
    async (ensureMode) => {
      mountGeminiPage({ includeModeButtons: false });
      bridge = createGeminiHarness();
      bridge.start('conversation.ready', { ensureMode });
      if (ensureMode === 'task') {
        await vi.advanceTimersByTimeAsync(3_900);
        expect(bridge.outcome()).toBeUndefined();
        await vi.advanceTimersByTimeAsync(200);
        expect(bridge.outcome()).toMatchObject({
          ok: false,
          error: {
            code: 'mode-unavailable',
            message: 'Gemini task mode switch was not found.',
          },
        });
      } else {
        await vi.advanceTimersByTimeAsync(100);
        expect(bridge.outcome()).toMatchObject({
          ok: true,
          data: {
            mode: 'chat',
            evidence: { modeSwitcherPresent: false },
          },
        });
      }
    },
  );

  it.each([undefined, 'chat', 'task'] as const)(
    'conversation.ready handles Temporary Chat (ensureMode: %s)',
    async (ensureMode) => {
      mountGeminiPage({ mode: 'task' });
      bridge = createGeminiHarness();
      bridge.start('conversation.ready', { ensureMode, tempChat: true });
      await vi.advanceTimersByTimeAsync(500);
      if (ensureMode === 'task') {
        expect(bridge.outcome()).toMatchObject({
          ok: false,
          error: {
            code: 'mode-unavailable',
            message: 'Gemini Temporary Chat does not support task mode.',
          },
        });
      } else {
        expect(bridge.outcome()).toMatchObject({
          ok: true,
          data: {
            mode: 'chat',
            evidence: { tempChat: true },
          },
        });
      }
    },
  );

  it('conversation.ready fails strictly when ensureMode: task switch is unconfirmed', async () => {
    mountGeminiPage();
    const taskButton = document.querySelector('button.gem-segmented-button-action:last-child')!;
    taskButton.replaceWith(taskButton.cloneNode(true));
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'task' });
    await vi.advanceTimersByTimeAsync(5_200);
    expect(errorCode(bridge.outcome())).toBe('mode-unavailable');
  });

  it('conversation.ready explicitly switches Task to Chat', async () => {
    mountGeminiPage({ mode: 'task' });
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat' });
    await vi.advanceTimersByTimeAsync(500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        mode: 'chat',
        switchedMode: { from: 'task', to: 'chat' },
        evidence: {
          lang: document.documentElement.lang,
          tempChat: false,
          modeSwitcherPresent: true,
        },
      },
    });
    const outcome = bridge.outcome();
    if (outcome?.ok) {
      expect(outcome.data).toHaveProperty('evidence');
      expect(outcome.data).not.toHaveProperty('evidence.taskModeUnavailableReason');
    }
  });

  it('conversation.ready preserves the observed mode of an existing conversation', async () => {
    const page = mountGeminiPage({ route: '/app/existing-conv', mode: 'task' });
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { expect: { conversationId: 'existing-conv' } });
    await vi.advanceTimersByTimeAsync(500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { mode: 'task', evidence: { lang: document.documentElement.lang, tempChat: false } },
    });
    expect(page.events().clicks).toBe(0);

    bridge.start('conversation.ready', {
      expect: { conversationId: 'existing-conv' },
      ensureMode: 'chat',
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(errorCode(bridge.outcome())).toBe('mode-unavailable');
  });
});

describe('Gemini conversation.ready Temporary Chat activation', () => {
  it('fails clearly when Gemini does not confirm Temporary Chat', async () => {
    const page = mountGeminiPage();
    // A Temporary Chat button whose press never shows: a send would go to a saved chat.
    const wrap = document.querySelector('temp-chat-button')!;
    const inert = document.createElement('button');
    inert.setAttribute('aria-label', '临时对话');
    inert.setAttribute('aria-pressed', 'false');
    wrap.replaceChildren(inert);
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'mode-unavailable', details: { reason: 'temp-chat-unconfirmed' } },
    });
    expect(page.isTempChatActive()).toBe(false);
  });

  // Live Chrome 159: no aria-pressed; the label flips and the chat window gets a class.
  // The label confirms the press; a button that still offers to turn it on vetoes the class.
  it.each([
    ['the button label', true, false, true],
    ['the chat-window class under a button that still offers it', false, true, false],
  ])('reads the live Temporary Chat markers: %s', async (_name, label, windowClass, on) => {
    mountGeminiPage();
    const chatWindow = document.createElement('chat-window');
    document.body.append(chatWindow);
    const wrap = document.querySelector('temp-chat-button')!;
    const live = document.createElement('button');
    live.setAttribute('aria-label', 'Turn on temporary chat');
    live.addEventListener('click', () => {
      if (label) live.setAttribute('aria-label', 'Turn off temporary chat');
      if (windowClass) chatWindow.classList.add('is-temporary-chat');
    });
    wrap.replaceChildren(live);
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
    await vi.advanceTimersByTimeAsync(on ? 2_000 : 15_000);
    expect(bridge.outcome()).toMatchObject(
      on
        ? { ok: true, data: { evidence: { tempChat: true } } }
        : {
            ok: false,
            error: { code: 'mode-unavailable', details: { reason: 'temp-chat-unconfirmed' } },
          },
    );
  });

  it('opens the sidebar only after load and presses the button found then', async () => {
    Object.defineProperty(document, 'readyState', { value: 'interactive', configurable: true });
    try {
      mountGeminiPage();
      const wrap = document.querySelector('temp-chat-button')!;
      wrap.replaceChildren();
      const toggle = document.createElement('button');
      toggle.setAttribute('aria-label', 'Open menu');
      let toggled = 0;
      toggle.addEventListener('click', () => {
        toggled += 1;
        const fresh = document.createElement('button');
        fresh.setAttribute('aria-label', 'Turn on temporary chat');
        fresh.addEventListener('click', () =>
          fresh.setAttribute('aria-label', 'Turn off temporary chat'),
        );
        wrap.replaceChildren(fresh);
      });
      document.body.append(toggle);
      bridge = createGeminiHarness();
      bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(toggled).toBe(0);
      Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(toggled).toBe(1);
      expect(bridge.outcome()).toMatchObject({ ok: true, data: { evidence: { tempChat: true } } });
    } finally {
      delete (document as { readyState?: DocumentReadyState }).readyState;
    }
  });

  it('accepts a Temporary Chat that is already on without looking for the button', async () => {
    mountGeminiPage();
    document.querySelector('temp-chat-button')!.replaceChildren();
    const chatWindow = document.createElement('chat-window');
    chatWindow.className = 'is-temporary-chat';
    document.body.append(chatWindow);
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { evidence: { tempChat: true } } });
  });

  it('waits for the page to finish loading before pressing Temporary Chat', async () => {
    Object.defineProperty(document, 'readyState', { value: 'interactive', configurable: true });
    try {
      const page = mountGeminiPage();
      bridge = createGeminiHarness();
      bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(page.isTempChatActive()).toBe(false);
      Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(page.isTempChatActive()).toBe(true);
      expect(bridge.outcome()).toMatchObject({ ok: true, data: { evidence: { tempChat: true } } });
    } finally {
      delete (document as { readyState?: DocumentReadyState }).readyState;
    }
  });
});

// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

  it.each([undefined, 'task'] as const)(
    'conversation.ready waits for delayed mode switcher hydration (ensureMode: %s)',
    async (ensureMode) => {
      mountGeminiPage();
      const switcher = document.querySelector('gem-segmented-button-row')!;
      switcher.remove();
      setTimeout(() => document.body.appendChild(switcher), 1_200);

      bridge = createGeminiHarness();
      bridge.start('conversation.ready', { ensureMode });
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
    },
  );

  it('conversation.ready defaults to Task when the switcher is present', async () => {
    mountGeminiPage();
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', {});
    await vi.advanceTimersByTimeAsync(500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        mode: 'task',
        switchedMode: { from: 'chat', to: 'task' },
        evidence: { tempChat: false, modeSwitcherPresent: true },
      },
    });
  });

  it.each([undefined, 'task', 'chat'] as const)(
    'conversation.ready handles a missing switcher (ensureMode: %s)',
    async (ensureMode) => {
      mountGeminiPage({ includeModeButtons: false });
      bridge = createGeminiHarness();
      bridge.start('conversation.ready', { ensureMode });
      await vi.advanceTimersByTimeAsync(3_900);
      expect(bridge.outcome()).toBeUndefined();
      await vi.advanceTimersByTimeAsync(200);
      if (ensureMode === 'task') {
        expect(errorCode(bridge.outcome())).toBe('mode-unavailable');
      } else {
        expect(bridge.outcome()).toMatchObject({
          ok: true,
          data: {
            mode: 'chat',
            evidence: {
              modeSwitcherPresent: false,
              ...(ensureMode === undefined
                ? { taskModeUnavailableReason: 'task-switch-not-found' }
                : {}),
            },
          },
        });
      }
    },
  );

  it.each([undefined, 'task'] as const)(
    'conversation.ready handles Temporary Chat (ensureMode: %s)',
    async (ensureMode) => {
      mountGeminiPage({ mode: 'task' });
      bridge = createGeminiHarness();
      bridge.start('conversation.ready', { ensureMode, tempChat: true });
      await vi.advanceTimersByTimeAsync(500);
      if (ensureMode === 'task') {
        expect(errorCode(bridge.outcome())).toBe('mode-unavailable');
      } else {
        expect(bridge.outcome()).toMatchObject({
          ok: true,
          data: {
            mode: 'chat',
            evidence: {
              tempChat: true,
              modeSwitcherPresent: false,
              taskModeUnavailableReason: 'temporary-chat',
            },
          },
        });
      }
    },
  );

  it.each([undefined, 'task'] as const)(
    'conversation.ready handles an unconfirmed Task switch (ensureMode: %s)',
    async (ensureMode) => {
      mountGeminiPage();
      const taskButton = document.querySelector('button.gem-segmented-button-action:last-child')!;
      taskButton.replaceWith(taskButton.cloneNode(true));
      bridge = createGeminiHarness();
      bridge.start('conversation.ready', { ensureMode });
      await vi.advanceTimersByTimeAsync(5_200);
      if (ensureMode === 'task') {
        expect(errorCode(bridge.outcome())).toBe('mode-unavailable');
      } else {
        expect(bridge.outcome()).toMatchObject({
          ok: true,
          data: {
            mode: 'chat',
            evidence: {
              modeSwitcherPresent: true,
              taskModeUnavailableReason: 'task-switch-unconfirmed',
            },
          },
        });
      }
    },
  );

  it('conversation.ready explicitly switches Task to Chat after hydration', async () => {
    mountGeminiPage({ mode: 'task' });
    const switcher = document.querySelector('gem-segmented-button-row')!;
    switcher.remove();
    setTimeout(() => document.body.appendChild(switcher), 1_200);
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat' });
    await vi.advanceTimersByTimeAsync(2_000);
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

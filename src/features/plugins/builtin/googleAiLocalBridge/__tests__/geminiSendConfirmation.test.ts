// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createGeminiHarness, type GeminiHarness } from './geminiHarness';
import { mountGeminiPage } from './geminiPageFixture';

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

function sendTurn(wanted: string, createText: (turn: HTMLElement) => void): void {
  const page = mountGeminiPage({ route: '/app' });
  page.setSendHandler(() => {
    page.editor.textContent = '';
    page.editor.classList.add('ql-blank');
    page.sendBtn.disabled = true;
    history.pushState({}, '', '/app/conv-confirm');
    const exchange = document.createElement('div');
    exchange.className = 'conversation-container';
    exchange.id = 'turn-confirm';
    const turn = document.createElement('user-query');
    createText(turn);
    exchange.append(turn);
    page.historyEl.append(exchange);
  });
  bridge = createGeminiHarness();
  bridge.start('composer.send', { text: wanted });
}

it('refuses a different turn containing the first 120 characters of the requested prompt', async () => {
  const shared = 'x'.repeat(120);
  sendTurn(`${shared} actual ending`, (turn) => {
    const line = document.createElement('p');
    line.className = 'query-text-line';
    line.textContent = `Wrong conversation ${shared} wrong ending`;
    turn.append(line);
  });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(bridge.outcome()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(65_000);
  expect(bridge.outcome()).toMatchObject({ ok: false });
});

it('refuses fallback turns where only nested control text matches the sent prompt', async () => {
  sendTurn('Requested prompt', (turn) => {
    turn.innerHTML =
      '<button>Requested prompt</button><div role="button">Requested prompt</div><mat-icon>Requested prompt</mat-icon>';
  });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(bridge.outcome()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(65_000);
  expect(bridge.outcome()).toMatchObject({ ok: false });
});

it('confirms the complete authored fallback text while ignoring adjacent controls', async () => {
  sendTurn('Requested prompt', (turn) => {
    turn.innerHTML =
      '<p>Requested prompt</p><button>Copy</button><div role="button">Edit</div><mat-icon>more_vert</mat-icon>';
  });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(bridge.outcome()).toMatchObject({ ok: true, data: { userTurnKey: 'turn-confirm:user' } });
});

it('confirms verified prompt lines wrapped inside a clickable role=button bubble and speaker label', async () => {
  sendTurn('Reply with only DONE', (turn) => {
    turn.innerHTML =
      '<div class="user-query-bubble-with-background" role="button"><span class="query-text"><span>你说</span><p class="query-text-line">Reply with only DONE</p></span></div>';
  });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(bridge.outcome()).toMatchObject({ ok: true, data: { userTurnKey: 'turn-confirm:user' } });
});

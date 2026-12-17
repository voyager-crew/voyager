// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { encodeBase64, sha256OfBytes } from '../shared/blobRelay';
import { createGeminiHarness, type GeminiHarness } from './geminiHarness';
import { mountGeminiPage, stampGeminiTurn } from './geminiPageFixture';
import { FakeDataTransfer, untilSettled } from './siteHarness';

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
    stampGeminiTurn(exchange, 'conv-confirm');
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

it('waits for the input area to finish swapping its editor before filling and sending', async () => {
  // Live Chrome: `.input-area.children-not-ready` holds a first editor that Gemini replaces
  // about 300 ms later; a prompt typed and sent into it is dropped or never confirmed.
  const page = mountGeminiPage({ route: '/app' });
  const settling = document.createElement('div');
  settling.className = 'input-area children-not-ready';
  settling.append(...Array.from(page.inputArea.childNodes));
  page.inputArea.append(settling);
  page.setSendHandler(() => {
    page.editor.textContent = '';
    page.editor.classList.add('ql-blank');
    page.sendBtn.disabled = true;
    history.pushState({}, '', '/app/conv-settled');
    const exchange = document.createElement('div');
    exchange.className = 'conversation-container';
    exchange.id = 'turn-settled';
    const turn = document.createElement('user-query');
    turn.innerHTML = '<p class="query-text-line">Reply with only PONG.</p>';
    exchange.append(turn);
    page.historyEl.append(exchange);
    stampGeminiTurn(exchange, 'conv-settled');
  });
  bridge = createGeminiHarness();
  bridge.start('composer.send', { text: 'Reply with only PONG.' });

  await vi.advanceTimersByTimeAsync(1_000);
  expect(page.events().execCommand).toBe(0);
  expect(page.editor.textContent).toBe('');

  settling.className = 'input-area children-ready';
  await vi.advanceTimersByTimeAsync(2_000);
  expect(bridge.outcome()).toMatchObject({
    ok: true,
    data: { conversationId: 'conv-settled', userTurnKey: 'turn-settled:user' },
  });
});

it('waits for the page to finish loading before filling and clicking send', async () => {
  // Live Chrome: a send clicked while `document.readyState` is still `interactive` is dropped
  // and the prompt stays in a composer whose send button looks enabled.
  Object.defineProperty(document, 'readyState', { value: 'interactive', configurable: true });
  try {
    const page = mountGeminiPage({ route: '/app' });
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      history.pushState({}, '', '/app/conv-loaded');
      const exchange = document.createElement('div');
      exchange.className = 'conversation-container';
      exchange.id = 'turn-loaded';
      const turn = document.createElement('user-query');
      turn.innerHTML = '<p class="query-text-line">Reply with only PONG.</p>';
      exchange.append(turn);
      page.historyEl.append(exchange);
      stampGeminiTurn(exchange, 'conv-loaded');
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: 'Reply with only PONG.' });

    await vi.advanceTimersByTimeAsync(3_000);
    expect(page.events().execCommand).toBe(0);
    expect(page.editor.textContent).toBe('');

    Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: 'conv-loaded', userTurnKey: 'turn-loaded:user' },
    });
  } finally {
    delete (document as { readyState?: DocumentReadyState }).readyState;
  }
});

it('bounds the page-load wait so the send keeps most of its lease', async () => {
  // A page that never reaches `complete` must not starve fill, send and confirmation.
  Object.defineProperty(document, 'readyState', { value: 'interactive', configurable: true });
  try {
    const page = mountGeminiPage({ route: '/app' });
    page.setSendHandler(() => {
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      history.pushState({}, '', '/app/conv-bounded');
      const exchange = document.createElement('div');
      exchange.className = 'conversation-container';
      exchange.id = 'turn-bounded';
      const turn = document.createElement('user-query');
      turn.innerHTML = '<p class="query-text-line">Reply with only PONG.</p>';
      exchange.append(turn);
      page.historyEl.append(exchange);
      stampGeminiTurn(exchange, 'conv-bounded');
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: 'Reply with only PONG.' });

    await vi.advanceTimersByTimeAsync(4_500);
    expect(page.events().execCommand).toBe(0);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: 'conv-bounded', userTurnKey: 'turn-bounded:user' },
    });
  } finally {
    delete (document as { readyState?: DocumentReadyState }).readyState;
  }
});

describe('Gemini composer.attach before the page has loaded', () => {
  it('waits for load before pasting the file into the composer', async () => {
    // untilSettled needs the real setImmediate.
    vi.useRealTimers();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    Object.defineProperty(document, 'readyState', { value: 'interactive', configurable: true });
    try {
      vi.stubGlobal('DataTransfer', FakeDataTransfer);
      mountGeminiPage({ includeFileInput: false });
      const bytes = new TextEncoder().encode('pasted content');
      const sha256 = await sha256OfBytes(bytes);
      let pastes = 0;
      document.addEventListener('paste', () => (pastes += 1), true);
      let read = false;
      bridge = createGeminiHarness((msg) => {
        if (msg.type !== 'gv.bridge.blob.read') return undefined;
        read = true;
        return { ok: true, base64: encodeBase64(bytes) };
      });
      bridge.start('composer.attach', {
        blobs: [{ blobId: 'b', name: 'p.txt', size: bytes.length, sha256, mime: 'text/plain' }],
      });
      // Reading and hashing the file takes real async work between timer ticks.
      await untilSettled(() => read);
      let ticks = 0;
      await untilSettled(() => (ticks += 1) > 40);
      expect(pastes).toBe(0);
      Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
      await untilSettled(() => pastes > 0);
      expect(pastes).toBe(1);
    } finally {
      delete (document as { readyState?: DocumentReadyState }).readyState;
      vi.unstubAllGlobals();
    }
  });

  it('pastes into the composer Gemini mounts while the page loads', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    Object.defineProperty(document, 'readyState', { value: 'interactive', configurable: true });
    try {
      vi.stubGlobal('DataTransfer', FakeDataTransfer);
      const page = mountGeminiPage({ includeFileInput: false });
      const bytes = new TextEncoder().encode('pasted content');
      const sha256 = await sha256OfBytes(bytes);
      const targets: EventTarget[] = [];
      document.addEventListener('paste', (e) => targets.push(e.target!), true);
      let read = false;
      bridge = createGeminiHarness((msg) => {
        if (msg.type !== 'gv.bridge.blob.read') return undefined;
        read = true;
        return { ok: true, base64: encodeBase64(bytes) };
      });
      bridge.start('composer.attach', {
        blobs: [{ blobId: 'b', name: 'p.txt', size: bytes.length, sha256, mime: 'text/plain' }],
      });
      await untilSettled(() => read);
      const fresh = page.editor.cloneNode(true) as HTMLElement;
      Object.defineProperty(fresh, 'isContentEditable', { value: true, configurable: true });
      page.editor.replaceWith(fresh);
      Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
      await untilSettled(() => targets.length > 0 || Boolean(bridge.outcome()));
      expect(targets).toEqual([fresh]);
    } finally {
      delete (document as { readyState?: DocumentReadyState }).readyState;
      vi.unstubAllGlobals();
    }
  });
});

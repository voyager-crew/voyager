// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type GeminiHarness, createGeminiHarness } from './geminiHarness';
import { mountGeminiPage } from './geminiPageFixture';
import { untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;

const setVisibility = (value: DocumentVisibilityState) =>
  Object.defineProperty(document, 'visibilityState', { value, configurable: true });

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  setVisibility('hidden');
});

afterEach(() => {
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

/** Live Chrome, background tab: footer stuck on `animated`, markdown panel still busy. */
function mountUnmarkedReply(assistantText = 'PONG') {
  const page = mountGeminiPage({
    route: '/app/conv-q',
    turns: [{ id: 'q', userText: 'Reply with only PONG.', assistantText }],
  });
  const reply = document.querySelector<HTMLElement>('#q model-response')!;
  const content = boxed(reply.querySelector<HTMLElement>('message-content')!);
  content.className = 'markdown markdown-main-panel';
  content.setAttribute('aria-busy', 'true');
  const footer = document.createElement('div');
  footer.className = 'response-footer animated';
  reply.append(footer);
  return { page, reply, content };
}

function startWait() {
  bridge = createGeminiHarness();
  bridge.start('turns.waitReply', {
    conversationId: 'conv-q',
    afterUserTurnKey: 'q:user',
    stableMs: 200,
  });
}

async function read() {
  bridge = createGeminiHarness();
  bridge.start('turns.read', { conversationId: 'conv-q', latest: true });
  await untilSettled(() => Boolean(bridge.outcome()));
  return bridge.outcome();
}

const stillGenerating = {
  ok: false,
  error: { code: 'unverified', details: { reason: 'still-generating' } },
};

describe('Gemini quiet finish in a background tab', () => {
  it('counts quiet time from when the stop button goes, not from the last text change', async () => {
    const { page } = mountUnmarkedReply();
    page.setStopMode(true);
    startWait();
    // A tool call or search: the text pauses while the stop button shows.
    await vi.advanceTimersByTimeAsync(5_000);
    page.setStopMode(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
  });

  it('counts quiet time from when a spinner goes', async () => {
    const { reply } = mountUnmarkedReply();
    const spinner = boxed(document.createElement('mat-progress-spinner'));
    reply.append(spinner);
    startWait();
    await vi.advanceTimersByTimeAsync(5_000);
    spinner.remove();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
  });

  it('does not read a partial answer while its thoughts are still streaming', async () => {
    const { reply } = mountUnmarkedReply('Partial');
    const thoughts = boxed(document.createElement('model-thoughts'));
    thoughts.textContent = 'Thinking';
    reply.prepend(thoughts);
    setInterval(() => thoughts.append(' more'), 200);
    expect(await read()).toMatchObject(stillGenerating);
  });

  it('does not read an empty answer even when its thoughts have stopped', async () => {
    const { reply } = mountUnmarkedReply('');
    const thoughts = boxed(document.createElement('model-thoughts'));
    thoughts.textContent = 'Thinking';
    reply.prepend(thoughts);
    expect(await read()).toMatchObject(stillGenerating);
  });

  it('turns.waitReply keeps waiting while thoughts grow under a partial answer', async () => {
    const { reply } = mountUnmarkedReply('Partial');
    const thoughts = boxed(document.createElement('model-thoughts'));
    reply.prepend(thoughts);
    setInterval(() => thoughts.append(' more'), 200);
    startWait();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(bridge.outcome()).toBeUndefined();
  });
});

describe('Gemini quiet finish is only for a background tab', () => {
  beforeEach(() => setVisibility('visible'));

  it('turns.waitReply waits for the finish marker in a visible tab', async () => {
    mountUnmarkedReply();
    startWait();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(bridge.outcome()).toBeUndefined();
  });

  it('turns.read reports still-generating at once in a visible tab', async () => {
    mountUnmarkedReply();
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-q', latest: true });
    await vi.advanceTimersByTimeAsync(300);
    expect(bridge.outcome()).toMatchObject(stillGenerating);
  });
});

describe('Gemini quiet finish restarts and content checks', () => {
  it('restarts the quiet window when the tab is shown and hidden again', async () => {
    mountUnmarkedReply();
    startWait();
    await vi.advanceTimersByTimeAsync(2_000);
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(1_000);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
  });

  it('restarts the quiet window when a frozen tab resumes', async () => {
    mountUnmarkedReply();
    startWait();
    await vi.advanceTimersByTimeAsync(2_500);
    document.dispatchEvent(new Event('resume'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
  });

  it('reads an audio-only answer like turns.waitReply does', async () => {
    const { content } = mountUnmarkedReply('');
    const audio = boxed(document.createElement('audio'));
    audio.setAttribute('src', 'https://example.test/a.mp3');
    content.append(audio);
    expect(await read()).toMatchObject({ ok: true });
  });

  it('does not take an image without a source for an answer', async () => {
    const { content } = mountUnmarkedReply('');
    content.append(boxed(document.createElement('img')));
    expect(await read()).toMatchObject(stillGenerating);
  });

  it('does not read a reply that is removed while it waits', async () => {
    const { reply } = mountUnmarkedReply();
    setTimeout(() => reply.remove(), 1_000);
    expect(await read()).toMatchObject(stillGenerating);
  });
});

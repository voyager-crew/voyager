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

const stillGenerating = {
  ok: false,
  error: { code: 'unverified', details: { reason: 'still-generating' } },
};

function startWait(conversationId: string, stableMs = 200) {
  bridge = createGeminiHarness();
  bridge.start('turns.waitReply', { conversationId, afterUserTurnKey: 'p:user', stableMs });
}

function startRead(conversationId: string) {
  bridge = createGeminiHarness();
  bridge.start('turns.read', { conversationId, latest: true });
}

describe('Gemini late chat id needs proof it is this chat', () => {
  it('does not hand back the id of a chat the person switched to', async () => {
    const page = mountGeminiPage({
      route: '/app',
      turns: [{ id: 'p', userText: 'Reply with only PONG.', assistantText: 'PONG', actions: true }],
    });
    startWait('gemini-temp');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toBeUndefined();
    // Another saved chat opens in the tab: its turns replace ours, then its route lands.
    document.querySelector('#p')!.remove();
    page.appendTurn({ id: 'other', userText: 'Something else', assistantText: 'Other reply' });
    stampGeminiTurn(document.querySelector('#other model-response')!, 'other-chat');
    history.pushState({}, '', '/app/other-chat');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
    expect(bridge.outcome()).not.toHaveProperty('data.conversation');
  });

  it('still hands back the id when the same chat gets it', async () => {
    mountGeminiPage({
      route: '/app',
      turns: [{ id: 'p', userText: 'Reply with only PONG.', assistantText: 'PONG', actions: true }],
    });
    startWait('gemini-temp');
    await vi.advanceTimersByTimeAsync(2_000);
    history.pushState({}, '', '/app/same-chat');
    stampGeminiTurn(document.querySelector('#p model-response')!, 'same-chat');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversation: { conversationId: 'same-chat' } },
    });
  });
});

describe('Gemini standalone progress bar in a reply', () => {
  function mountWithProgressBar() {
    mountGeminiPage({
      route: '/app/conv-p',
      turns: [{ id: 'p', userText: 'Make a chart.', assistantText: 'Partial', actions: true }],
    });
    const bar = boxed(document.createElement('div'));
    bar.setAttribute('role', 'progressbar');
    document.querySelector('#p model-response')!.append(bar);
    return bar;
  }

  it.each(['visible', 'hidden'] as const)('keeps turns.read from reading (%s tab)', async (vis) => {
    setVisibility(vis);
    mountWithProgressBar();
    startRead('conv-p');
    await vi.advanceTimersByTimeAsync(12_000);
    expect(bridge.outcome()).toMatchObject(stillGenerating);
  });

  it.each(['visible', 'hidden'] as const)('keeps turns.waitReply waiting (%s tab)', async (vis) => {
    setVisibility(vis);
    const bar = mountWithProgressBar();
    startWait('conv-p');
    await vi.advanceTimersByTimeAsync(8_000);
    expect(bridge.outcome()).toBeUndefined();
    bar.remove();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
  });
});

describe('Gemini quiet finish in a hidden tab', () => {
  function mountUnmarked(text: string) {
    setVisibility('hidden');
    mountGeminiPage({
      route: '/app/conv-q',
      turns: [{ id: 'p', userText: 'Reply with a long line.', assistantText: text }],
    });
    const reply = document.querySelector<HTMLElement>('#p model-response')!;
    const content = boxed(reply.querySelector<HTMLElement>('message-content')!);
    content.className = 'markdown markdown-main-panel';
    content.setAttribute('aria-busy', 'true');
    const footer = document.createElement('div');
    footer.className = 'response-footer animated';
    reply.append(footer);
    return content;
  }

  it('turns.read restarts its quiet window when the tab resumes', async () => {
    mountUnmarked('PONG');
    startRead('conv-q');
    // Small steps with real ticks: the read hashes its output with real async work.
    const advance = async (ms: number) => {
      for (let t = 0; t < ms; t += 50) {
        await vi.advanceTimersByTimeAsync(50);
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    await advance(2_500);
    document.dispatchEvent(new Event('resume'));
    // Without the restart it would be done by now (quiet since 0 s).
    await advance(2_250);
    expect(bridge.outcome()).toBeUndefined();
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { markdown: 'PONG' } });
  });

  it('turns.waitReply sees an edit that keeps the same length', async () => {
    const tail = 'x'.repeat(200);
    const content = mountUnmarked('A' + tail);
    const p = content.querySelector('p') ?? content;
    let n = 0;
    setInterval(() => {
      n += 1;
      p.textContent = String.fromCharCode(65 + (n % 26)) + tail;
    }, 1_000);
    startWait('conv-q');
    await vi.advanceTimersByTimeAsync(8_000);
    expect(bridge.outcome()).toBeUndefined();
  });
});

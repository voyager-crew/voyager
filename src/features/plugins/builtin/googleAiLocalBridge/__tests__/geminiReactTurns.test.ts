// @vitest-environment-options { "url": "https://gemini.google.com/app/abbaabba" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readReactTurnKey } from '@/pages/content/fork/turnId';

import {
  readAssistantTurnKey,
  readGeminiAssistantTurns,
  readGeminiUserTurns,
  readUserTurnKey,
} from '../gemini/pageReaders';
import { createGeminiHarness } from './geminiHarness';
import { untilSettled } from './siteHarness';

const conversationId = 'abbaabba';

// Based on geminiReactTimestamps.test.ts. IDs and texts are synthetic.
// The thoughts case adds two synthetic, visible thought blocks to exercise scoping.
function exchange(i: number, answered = true, thoughts = false): string {
  const thought = thoughts
    ? '<model-thoughts><div class="thoughts-content">T' + i + '</div></model-thoughts>'
    : '';
  const reply = answered
    ? '<section data-test-id="model-response" data-turn-status>' +
      thought +
      '<div data-model-response-turn-id="r_0000000' +
      i +
      '" data-highlight-to-ask-host data-inline-copy-host>' +
      '<div><p><span>A' +
      i +
      '</span></p></div></div>' +
      '<div role="toolbar" data-testid="chat-response-action-bar"></div></section>'
    : '';
  return (
    '<div' +
    (i === 2 ? ' data-testid="latest-turn-exchange"' : '') +
    '>' +
    '<section data-test-id="user-query"><div data-testid="user-prompt-bubble">' +
    '<div data-testid="user-prompt-content"><p>Q' +
    i +
    '</p></div></div></section>' +
    reply +
    '</div>'
  );
}

function mount({ separate = false, answered = true, thoughts = false, articleId = false } = {}) {
  const wrap = (s: string) =>
    (articleId ? '<article id="thread">' : '<article>') + '<div>' + s + '</div></article>';
  const first = exchange(1, true, thoughts);
  const second = exchange(2, answered, thoughts);
  document.body.innerHTML =
    '<div data-chat-container><div data-chat-scrollport data-id>' +
    '<div role="presentation">' +
    (separate ? wrap(first) + wrap(second) : wrap(first + second)) +
    '</div></div></div>';
}

describe('Gemini Local Bridge on React conversation pages', () => {
  let bridge: ReturnType<typeof createGeminiHarness>;
  beforeEach(() => {
    history.replaceState({}, '', '/app/' + conversationId);
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    bridge = createGeminiHarness();
  });

  afterEach(() => {
    const running = bridge.runtime.runningTaskId;
    if (running) bridge.runtime.abort(running);
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  async function waitForSecond(answered: boolean) {
    const users = readGeminiUserTurns();
    expect(users).toHaveLength(2);
    expect(users[1].textContent).toBe('Q2');
    expect(readReactTurnKey(users[1])).toBe(answered ? 's-00000002' : null);
    const afterUserTurnKey = readUserTurnKey(users[1], 1);
    bridge.start('turns.waitReply', { conversationId, afterUserTurnKey, stableMs: 1000 });
    await vi.advanceTimersByTimeAsync(2200);
    return bridge.outcome();
  }

  it.each([true, false])(
    'returns A2 when asked about Q2, separate articles = %s',
    async (separate) => {
      mount({ separate });
      const waited = await waitForSecond(true);
      expect(waited).toMatchObject({ ok: true, data: { status: 'complete' } });
      if (!waited?.ok) return;
      const data: unknown = waited.data;
      if (
        !data ||
        typeof data !== 'object' ||
        !('assistantTurnKey' in data) ||
        typeof data.assistantTurnKey !== 'string'
      )
        throw new Error('Missing assistant turn key');
      const { assistantTurnKey } = data;
      bridge.start('turns.read', { conversationId, assistantTurnKey });
      await untilSettled(() => Boolean(bridge.outcome()));
      expect(bridge.outcome()).toMatchObject({ ok: true, data: { markdown: 'A2' } });
    },
  );

  it('watches the requested reply through remounts without cloning the streamed body', async () => {
    mount();
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const clone = vi.spyOn(Node.prototype, 'cloneNode');
    const answer = readGeminiAssistantTurns()[1];
    const key = readUserTurnKey(readGeminiUserTurns()[1], 1);
    bridge.start('turns.waitReply', { conversationId, afterUserTurnKey: key, stableMs: 1000 });
    await vi.advanceTimersByTimeAsync(300);
    expect(observe.mock.calls.some(([node]) => node === answer)).toBe(true);
    mount();
    const replacement = readGeminiAssistantTurns()[1];
    replacement.querySelector('span')!.textContent = 'Updated';
    await vi.advanceTimersByTimeAsync(2200);
    expect(observe.mock.calls.some(([node]) => node === replacement)).toBe(true);
    expect(observe.mock.calls.some(([node]) => node === document)).toBe(false);
    expect(clone).not.toHaveBeenCalled();
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { status: 'complete' } });
  });

  it('never uses a shared article id as a turn key', async () => {
    mount({ articleId: true });
    const [a, b] = readGeminiUserTurns();
    expect(readUserTurnKey(a, 0)).not.toEqual(readUserTurnKey(b, 1));
    const waited = await waitForSecond(true);
    expect(waited).toMatchObject({
      ok: true,
      data: { assistantTurnKey: readAssistantTurnKey(readGeminiAssistantTurns()[1], 1) },
    });
    const [first, second] = readGeminiAssistantTurns();
    expect(readAssistantTurnKey(first, 0)).not.toEqual(readAssistantTurnKey(second, 1));
  });

  it('keeps waiting for Q2 when only A1 has mounted', async () => {
    mount({ answered: false });
    expect(await waitForSecond(false)).toBeUndefined();
  });

  it('keeps other turns out of the latest reply when both show thought blocks', async () => {
    mount({ thoughts: true });
    bridge.start('turns.read', { conversationId, latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { markdown: 'A2', thoughts: 'T2' } });
  });
});

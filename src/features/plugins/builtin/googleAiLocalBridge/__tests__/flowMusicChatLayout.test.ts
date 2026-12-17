// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://www.flowmusic.app/" }
/**
 * The redesigned Flow Music (live 2026-12-15): one ongoing chat at
 * `/session/<id>`, reached from `/` through `/session`. Its messages are
 * `.chat-history-part[data-quote-role]`; the composer sits in `[data-prompt-box]`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLOWMUSIC_BRIDGE_CONFIG } from '../flowmusic';
import { type SiteHarness, createSiteHarness, errorCode, untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));
vi.mock('webextension-polyfill', () => ({
  default: { runtime: { sendMessage: vi.fn(async () => undefined) } },
}));

const CHAT_ID = '22d1df83-db54-4713-99b5-a45e7df20787';
const SONG_ID = '582689cd-cbdd-489c-b53e-8ad9235367fb';

let bridge: SiteHarness;

/**
 * jsdom has no `checkVisibility`, so every visibility check falls back to its
 * getComputedStyle (~0.2 ms a call). These waits span up to 90 s of page time,
 * looked at every 500 ms, which made one test cost seconds of CPU and time out
 * on loaded CI runners. This page has no stylesheet, so `hidden` and inline
 * styles up the tree decide visibility exactly as getComputedStyle would.
 */
function shownByMarkup(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.hasAttribute('hidden')) return false;
    const style = (node as HTMLElement).style;
    if (style?.display === 'none') return false;
    if (style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}

beforeEach(() => {
  Object.defineProperty(Element.prototype, 'checkVisibility', {
    value(this: Element) {
      return shownByMarkup(this);
    },
    configurable: true,
  });
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(Element.prototype, 'checkVisibility');
});

function producerPart(html: string, key?: string): string {
  return `<div class="chat-history-part producer-part" data-quote-role="producer"${
    key ? ` data-turn-key="${key}"` : ''
  }><div data-producer-bubble="true">${html}</div></div>`;
}

function trackHtml(title: string): string {
  return `<div class="group"><button aria-label="Play ${title}"></button><a href="/song/${SONG_ID}">${title}</a><span>0:45 • Minimal electronic</span></div>`;
}

/** `/session` with the composer but no history yet, as the redirect from `/` shows it. */
function mountLoadingChat(): { textarea: HTMLTextAreaElement; history: HTMLElement } {
  history.replaceState(null, '', '/session');
  document.body.innerHTML = `
    <main>
      <div class="chat-history"></div>
      <div data-prompt-box="">
        <div data-prompt-text-row="true"><textarea aria-label="Chat message" placeholder="Message Producer"></textarea></div>
        <div data-prompt-buttons="true"><button aria-label="Send message" disabled></button></div>
      </div>
    </main>`;
  const textarea = document.querySelector('textarea')!;
  const send = document.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!;
  textarea.addEventListener('input', () => {
    send.disabled = textarea.value.trim() === '';
  });
  return { textarea, history: document.querySelector('.chat-history')! };
}

function loadChat(chat: HTMLElement, textarea: HTMLTextAreaElement): void {
  history.replaceState(null, '', `/session/${CHAT_ID}`);
  chat.innerHTML = [
    producerPart('<p>Flow Music just got a new look.</p>'),
    producerPart('<p>Want to pick up where we left off?</p><button>Something new</button>'),
  ].join('');
  // Loading the history resets the composer.
  textarea.value = '';
}

/** The loaded chat with one sent message, as `turns.waitReply` starts from it. */
function mountSentChat(): { chat: HTMLElement; userKey: string } {
  const { textarea, history: chat } = mountLoadingChat();
  loadChat(chat, textarea);
  const userKey = `${CHAT_ID}:user-msg-2`;
  chat.insertAdjacentHTML(
    'beforeend',
    `<div class="chat-history-part user-part" data-quote-role="user" data-turn-key="${userKey}"><div data-user-bubble="true">bed</div></div>`,
  );
  return { chat, userKey };
}

describe('Flow Music redesigned single chat', () => {
  it('conversation.ready waits for the ongoing chat to load before it reports ready', async () => {
    const { textarea, history: chat } = mountLoadingChat();
    setTimeout(() => loadChat(chat, textarea), 2_500);
    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);

    bridge.start('conversation.ready', {});
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: CHAT_ID, evidence: { chatSettled: true } },
    });
  });

  it('composer.send is unverified when the composer empties but no message shows', async () => {
    const { textarea, history: chat } = mountLoadingChat();
    loadChat(chat, textarea);
    // Send does nothing visible but the box empties (the old false "sent").
    document.querySelector('button[aria-label="Send message"]')!.addEventListener('click', () => {
      textarea.value = '';
    });
    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);

    bridge.start('composer.send', { text: 'A 45 second minimal electronic bed' });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(errorCode(bridge.outcome())).toBe('send-unverified');
  });

  it('sends, waits past the acknowledgement for the track, and reads the whole reply', async () => {
    const { textarea, history: chat } = mountLoadingChat();
    loadChat(chat, textarea);
    document.querySelector('button[aria-label="Send message"]')!.addEventListener('click', () => {
      const prompt = textarea.value;
      textarea.value = '';
      const user = document.createElement('div');
      user.className = 'chat-history-part user-part';
      user.dataset.quoteRole = 'user';
      user.innerHTML = `<div data-user-bubble="true">${prompt}</div>`;
      chat.append(user);
      // The server names the message a moment later.
      setTimeout(() => user.setAttribute('data-turn-key', `${CHAT_ID}:user-msg-1`), 300);
    });
    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);

    bridge.start('composer.send', { text: 'A 45 second minimal electronic bed' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: CHAT_ID, userTurnKey: `${CHAT_ID}:user-msg-1` },
    });

    bridge.start('turns.waitReply', {
      conversationId: CHAT_ID,
      afterUserTurnKey: `${CHAT_ID}:user-msg-1`,
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(500);
    chat.insertAdjacentHTML(
      'beforeend',
      producerPart('<p>On it: a clean 120 BPM bed.</p>', `${CHAT_ID}:producer-ack`),
    );
    // The acknowledgement alone, quiet for 30 s, is not the reply.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(bridge.outcome()).toBeUndefined();
    chat.insertAdjacentHTML(
      'beforeend',
      producerPart(trackHtml('Flash Grid'), `${CHAT_ID}:producer-track`),
    );
    await vi.advanceTimersByTimeAsync(6_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: `${CHAT_ID}:producer-track`, status: 'complete' },
    });

    bridge.start('turns.read', {
      conversationId: CHAT_ID,
      assistantTurnKey: `${CHAT_ID}:producer-track`,
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    const read = bridge.outcome();
    expect(read).toMatchObject({
      ok: true,
      data: {
        turnKey: `${CHAT_ID}:producer-track`,
        files: [{ kind: 'media', controlRef: `fm:song:${SONG_ID}` }],
      },
    });
    const markdown = (read as { data: { markdown: string } }).data.markdown;
    expect(markdown).toContain('On it: a clean 120 BPM bed.');
    expect(markdown).toContain('Flash Grid');
    expect(markdown).not.toContain('Flow Music just got a new look');
  });

  it('waits through a failed song Producer retries', async () => {
    const { chat, userKey } = mountSentChat();
    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);

    bridge.start('turns.waitReply', { conversationId: CHAT_ID, afterUserTurnKey: userKey });
    chat.insertAdjacentHTML(
      'beforeend',
      producerPart('<p>On the way.</p><div>Generating song 4%</div>', 'p-fail'),
    );
    await vi.advanceTimersByTimeAsync(2_000);
    chat.lastElementChild!.innerHTML =
      "<p>On the way.</p><div>Silicon Ascent didn't finish</div><div>Something went wrong</div>";
    await vi.advanceTimersByTimeAsync(4_000);
    chat.insertAdjacentHTML(
      'beforeend',
      producerPart('<p>Dialing it in.</p><div>Generating song 6%</div>', 'p-retry'),
    );
    await vi.advanceTimersByTimeAsync(40_000);
    expect(bridge.outcome()).toBeUndefined();
    chat.lastElementChild!.innerHTML = `<p>Dialing it in.</p>${trackHtml('Silicon Ascent')}`;
    await vi.advanceTimersByTimeAsync(6_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'p-retry', status: 'complete' },
    });
  });

  it('fails a failed song Producer does not retry instead of waiting out the text-only window', async () => {
    const { chat, userKey } = mountSentChat();
    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);

    bridge.start('turns.waitReply', { conversationId: CHAT_ID, afterUserTurnKey: userKey });
    chat.insertAdjacentHTML(
      'beforeend',
      producerPart("<div>Silicon Ascent didn't finish</div><div>Something went wrong</div>", 'p-x'),
    );
    await vi.advanceTimersByTimeAsync(31_000);
    expect(errorCode(bridge.outcome())).toBe('reply-failed');
  });
});

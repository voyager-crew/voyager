// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { noteGeminiTempChatRequested } from '../gemini/pageReaders';
import { encodeBase64, sha256OfBytes } from '../shared/blobRelay';
import { type GeminiHarness, createGeminiHarness } from './geminiHarness';
import { mountGeminiPage } from './geminiPageFixture';
import { FakeDataTransfer, untilSettled } from './siteHarness';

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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const UNCONFIRMED = {
  ok: false,
  error: { code: 'mode-unavailable', details: { reason: 'temp-chat-unconfirmed' } },
};

/** conversation.ready turns Temporary Chat on; the chat window shows it too. */
async function startTempChat(onBlobRead?: () => void) {
  const page = mountGeminiPage({ route: '/app', includeFileInput: false });
  const chatWindow = document.createElement('chat-window');
  document.body.append(chatWindow);
  document
    .querySelector('temp-chat-button button')!
    .addEventListener('click', () => chatWindow.classList.add('is-temporary-chat'));
  bridge = createGeminiHarness((msg) => {
    if (msg.type !== 'gv.bridge.blob.read') return undefined;
    onBlobRead?.();
    return { ok: true, base64: encodeBase64(new TextEncoder().encode('private')) };
  });
  bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
  await untilSettled(() => Boolean(bridge.outcome()));
  expect(bridge.outcome()).toMatchObject({ ok: true, data: { evidence: { tempChat: true } } });
  expect(chatWindow.classList.contains('is-temporary-chat')).toBe(true);
  return page;
}

/** A normal composer remounts; the old chat window keeps its Temporary Chat class. */
const remountNormal = {
  'aria-pressed="false"': () =>
    document.querySelector('temp-chat-button button')!.setAttribute('aria-pressed', 'false'),
  '"Turn on temporary chat"': () => {
    const offer = document.createElement('button');
    offer.setAttribute('aria-label', 'Turn on temporary chat');
    document.querySelector('temp-chat-button')!.replaceChildren(offer);
  },
};

describe('Gemini Temporary Chat with conflicting markers', () => {
  it.each(Object.entries(remountNormal))(
    'composer.send refuses when the button says %s',
    async (_label, remount) => {
      const page = await startTempChat();
      remount();
      const clicks = page.events().clicks;
      bridge.start('composer.send', { text: 'Reply with only PONG.' });
      await vi.advanceTimersByTimeAsync(3_000);
      expect(bridge.outcome()).toMatchObject(UNCONFIRMED);
      expect(page.events().clicks).toBe(clicks);
    },
  );
});

describe('Gemini --temp --attach when a normal composer replaces the temporary one', () => {
  it('delivers no file', async () => {
    // Reading and hashing the file needs the real setImmediate.
    vi.stubGlobal('DataTransfer', FakeDataTransfer);
    await startTempChat(remountNormal['aria-pressed="false"']);
    let pastes = 0;
    document.addEventListener('paste', () => (pastes += 1), true);
    const bytes = new TextEncoder().encode('private');
    bridge.start('composer.attach', {
      blobs: [
        {
          blobId: 'b',
          name: 'p.txt',
          size: bytes.length,
          sha256: await sha256OfBytes(bytes),
          mime: 'text/plain',
        },
      ],
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject(UNCONFIRMED);
    expect(pastes).toBe(0);
  });
});

describe('Gemini thoughts panel beside its reply with a progress bar', () => {
  it('turns.read does not return the partial reply', async () => {
    setVisibility('hidden');
    mountGeminiPage({
      route: '/app/conv-pb',
      turns: [{ id: 'p', userText: 'Think first.', assistantText: 'Partial' }],
    });
    const reply = document.querySelector<HTMLElement>('#p model-response')!;
    const footer = document.createElement('div');
    footer.className = 'response-footer animated';
    reply.append(footer);
    const thoughts = document.createElement('model-thoughts');
    thoughts.textContent = 'Thinking';
    const bar = document.createElement('div');
    bar.setAttribute('role', 'progressbar');
    bar.getBoundingClientRect = () =>
      ({ width: 200, height: 4, top: 0, left: 0, right: 200, bottom: 4 }) as DOMRect;
    thoughts.append(bar);
    reply.before(thoughts);
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-pb', latest: true });
    await vi.advanceTimersByTimeAsync(12_000);
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: { code: 'unverified', details: { reason: 'still-generating' } },
    });
  });
});

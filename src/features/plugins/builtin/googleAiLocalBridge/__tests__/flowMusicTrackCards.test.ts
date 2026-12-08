// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://www.flowmusic.app/" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLOWMUSIC_BRIDGE_CONFIG } from '../flowmusic';
import { FakeDataTransfer, type SiteHarness, createSiteHarness, untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));
vi.mock('webextension-polyfill', () => ({
  default: { runtime: { sendMessage: vi.fn(async () => undefined) } },
}));

let bridge: SiteHarness;

function mountSessionComposer(sessionPath: string) {
  document.body.innerHTML = `
    <header><span class="user-pill">Ultra</span></header>
    <main class="chat-stream"></main>
    <form class="chat-composer">
      <textarea aria-label="Chat message" placeholder="Describe a song..."></textarea>
      <button type="button" aria-label="Send message">Send</button>
    </form>
  `;
  history.replaceState(null, '', sessionPath);
  const stream = document.querySelector('.chat-stream')!;
  const textarea = document.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Chat message"]',
  )!;
  const sendBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!;
  sendBtn.addEventListener('click', () => {
    textarea.value = '';
    const loader = document.createElement('div');
    loader.setAttribute('role', 'progressbar');
    stream.appendChild(loader);
  });
  return { stream };
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  vi.stubGlobal('DataTransfer', FakeDataTransfer);
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Flow Music live track card detection', () => {
  it('composer.send, turns.waitReply, and turns.read handle Play-button track cards without <audio>', async () => {
    const { stream } = mountSessionComposer('/session/sess-live-cards');

    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);
    bridge.start('composer.send', { text: 'Lo-fi study beats' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        conversationId: 'sess-live-cards',
        userTurnKey: 'fm-batch-0-0-0',
      },
    });

    bridge.start('turns.waitReply', {
      conversationId: 'sess-live-cards',
      afterUserTurnKey: 'fm-batch-0-0-0',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(600);
    expect(bridge.outcome()).toBeUndefined();

    document.querySelector('[role="progressbar"]')?.remove();
    const card = document.createElement('div');
    card.className = 'group rounded-lg p-3';
    card.innerHTML = `
      <button type="button" aria-label="Play Late Night Desk">Play</button>
      <div>
        <h3>Late Night Desk</h3>
        <p>Warm electric piano with vinyl crackle, 84 BPM</p>
      </div>
      <button type="button" aria-label="More options for Late Night Desk">More</button>
      <button type="button" aria-label="Share link for Late Night Desk">Share</button>
    `;
    stream.appendChild(card);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        assistantTurnKey: 'fm-tracks-0-1',
        status: 'complete',
        evidence: { trackCount: 1, audioCount: 0 },
      },
    });

    bridge.start('turns.read', {
      conversationId: 'sess-live-cards',
      assistantTurnKey: 'fm-tracks-0-1',
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    const readOutcome = bridge.outcome();
    expect(readOutcome).toMatchObject({
      ok: true,
      data: { turnKey: 'fm-tracks-0-1' },
    });
    if (readOutcome?.ok) {
      const md = (readOutcome.data as { markdown: string }).markdown;
      expect(md).toContain('## Late Night Desk');
      expect(md).toContain('Warm electric piano with vinyl crackle, 84 BPM');
      expect(md).toContain('/session/sess-live-cards');
    }

    // Second prompt encodes trackBaseline=1 and waits for track #2
    bridge.start('composer.send', { text: 'Upbeat morning jazz' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        conversationId: 'sess-live-cards',
        userTurnKey: 'fm-batch-0-0-1',
      },
    });

    bridge.start('turns.waitReply', {
      conversationId: 'sess-live-cards',
      afterUserTurnKey: 'fm-batch-0-0-1',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(600);
    expect(bridge.outcome()).toBeUndefined();

    document.querySelector('[role="progressbar"]')?.remove();
    const card2 = document.createElement('div');
    card2.className = 'group rounded-lg p-3';
    card2.innerHTML = `
      <button type="button" aria-label="Play Morning Espresso">Play</button>
      <div>Morning Espresso Acoustic jazz trio, 112 BPM</div>
    `;
    stream.appendChild(card2);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        assistantTurnKey: 'fm-tracks-1-2',
        status: 'complete',
        evidence: { trackCount: 2 },
      },
    });
  });

  it('turns.read discovers /song/<uuid> audio candidates and files.download ignores forged caller href', async () => {
    const songId = '2b6669f2-7a3c-4fd7-9b6d-997e74613445';
    const expectedUrl = `https://storage.googleapis.com/producer-app-public/clips/${songId}.m4a`;
    document.body.innerHTML = `
      <header><span class="user-pill">Ultra</span></header>
      <main class="chat-stream">
        <div class="group rounded-lg p-3">
          <button type="button" aria-label="Play Quiet Hours Loop">Play</button>
          <a href="/song/${songId}">Quiet Hours Loop</a>
        </div>
      </main>
    `;
    history.replaceState(null, '', '/session/sess-song-links');

    const mediaFetchUrls: string[] = [];
    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG, (msg) => {
      if (msg.type === 'gv.bridge.media.fetch' && typeof msg.url === 'string') {
        mediaFetchUrls.push(msg.url);
        return {
          ok: true,
          file: {
            blobId: 'blob-fm-song',
            name: `${songId}.m4a`,
            size: 128,
            sha256: 'a'.repeat(64),
            mime: 'audio/mp4',
          },
        };
      }
      return undefined;
    });
    bridge.start('turns.read', {
      conversationId: 'sess-song-links',
      latest: true,
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        files: [
          {
            kind: 'media',
            label: 'Quiet Hours Loop',
            href: expectedUrl,
            controlRef: 'fm:song:0',
          },
        ],
      },
    });

    bridge.start('files.download', {
      conversationId: 'sess-song-links',
      assistantTurnKey: 'fm-tracks-0-1',
      candidate: {
        kind: 'media',
        label: 'Quiet Hours Loop',
        controlRef: 'fm:song:0',
        href: 'https://drive.usercontent.google.com/forged-private-file',
      },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { blobId: 'blob-fm-song' } });
    expect(mediaFetchUrls).toEqual([expectedUrl]);
  });
});

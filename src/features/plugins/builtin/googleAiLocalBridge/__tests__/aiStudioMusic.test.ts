// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://aistudio.google.com/new_music?model=lyria-3.5" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AISTUDIO_MUSIC_ID } from '../aistudio/pageReaders';
import { encodeBase64 } from '../shared/blobRelay';
import { mountAiStudioMusic } from './aiStudioMusicFixture';
import { createAiStudioHarness } from './aiStudioRunHarness';
import { type SiteHarness, errorCode } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: SiteHarness | undefined;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge?.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const MP3 = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0x21]);
const dataUrl = (bytes: Uint8Array) => `data:audio/mpeg;base64,${encodeBase64(bytes)}`;

describe('AI Studio music', () => {
  it('reveals the composer, generates a song, reads it and downloads the mp3 from its data: URL', async () => {
    const page = mountAiStudioMusic();
    const h = createAiStudioHarness();
    bridge = h.bridge;
    expect(document.querySelector('ms-music-component')).toBeNull();
    expect(await h.run('conversation.ready', {})).toMatchObject({
      ok: true,
      data: { conversationId: null, evidence: { music: true, model: 'lyria-3.5' } },
    });
    expect(document.querySelector('ms-music-component textarea')).not.toBeNull();

    const sent = await h.run('composer.send', { text: 'Upbeat lo-fi hip hop, 30 seconds' });
    expect(sent).toMatchObject({
      ok: true,
      data: { conversationId: AISTUDIO_MUSIC_ID, ephemeral: true, userTurnKey: 'music-after:none' },
    });

    h.bridge.start('turns.waitReply', {
      conversationId: AISTUDIO_MUSIC_ID,
      afterUserTurnKey: 'music-after:none',
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.bridge.outcome()).toBeUndefined();
    page.finish(dataUrl(MP3), 'Upbeat Lo-Fi Hip Hop Beat');
    await vi.advanceTimersByTimeAsync(3_000);
    const reply = h.bridge.outcome();
    expect(reply).toMatchObject({
      ok: true,
      data: { assistantTurnKey: expect.stringMatching(/^music-/) },
    });
    expect(reply).not.toMatchObject({ data: { conversation: expect.anything() } });
    const turnKey = reply?.ok ? (reply.data as { assistantTurnKey: string }).assistantTurnKey : '';

    const read = await h.run('turns.read', {
      conversationId: AISTUDIO_MUSIC_ID,
      assistantTurnKey: turnKey,
    });
    expect(read).toMatchObject({
      ok: true,
      data: {
        markdown: '# Upbeat Lo-Fi Hip Hop Beat',
        files: [
          {
            kind: 'media',
            label: 'Upbeat Lo-Fi Hip Hop Beat.mp3',
            controlRef: `aistudio:${turnKey}`,
          },
        ],
      },
    });
    const candidate = read?.ok ? (read.data as { files: unknown[] }).files[0] : null;
    const file = await h.run('files.download', {
      conversationId: AISTUDIO_MUSIC_ID,
      assistantTurnKey: turnKey,
      candidate,
    });
    expect(file).toMatchObject({
      ok: true,
      data: { name: 'Upbeat Lo-Fi Hip Hop Beat.mp3', mime: 'audio/mpeg', size: MP3.length },
    });

    // The next song replaces the player: the old candidate is gone, not silently another song.
    page.finish(dataUrl(new Uint8Array([9, 9, 9])), 'Another');
    expect(
      errorCode(
        await h.run('files.download', {
          conversationId: AISTUDIO_MUSIC_ID,
          assistantTurnKey: turnKey,
          candidate,
        }),
      ),
    ).toBe('not-found');
  });

  it('refuses another model on a music page', async () => {
    mountAiStudioMusic();
    const h = createAiStudioHarness();
    bridge = h.bridge;
    expect(
      errorCode(await h.run('model.select', { target: { mode: 'chat', model: 'gemini-4-neon' } })),
    ).toBe('model-not-found');
  });
});

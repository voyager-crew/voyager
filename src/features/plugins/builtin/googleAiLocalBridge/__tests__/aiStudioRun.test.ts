// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://aistudio.google.com/prompts/new_chat" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AISTUDIO_NEW_CHAT_ID } from '../aistudio/pageReaders';
import { mountAiStudioChat } from './aiStudioFixture';
import { blobRefFor, createAiStudioHarness } from './aiStudioRunHarness';
import { FakeDataTransfer, type SiteHarness, errorCode } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

const PROMPT_ID = '11XVTPnE30jhqOL4MF9fogEyHKkw4_nES';
let bridge: SiteHarness | undefined;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  vi.stubGlobal('DataTransfer', FakeDataTransfer);
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge?.runtime.abort(running);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('AI Studio chat run', () => {
  it('sends into a new chat, waits, learns the saved id, and reads text with thoughts', async () => {
    const page = mountAiStudioChat();
    const h = createAiStudioHarness();
    bridge = h.bridge;
    const sent = await h.run('composer.send', { text: 'Why is the sky blue?' });
    expect(sent).toMatchObject({
      ok: true,
      data: {
        conversationId: AISTUDIO_NEW_CHAT_ID,
        ephemeral: true,
        userTurnKey: expect.stringMatching(/^turn-/),
      },
    });
    // Voyager's own textarea is never typed into.
    expect(document.querySelector<HTMLTextAreaElement>('.gv-pm-panel textarea')?.value).toBe('');
    const userTurnKey = sent?.ok ? (sent.data as { userTurnKey: string }).userTurnKey : '';

    h.bridge.start('turns.waitReply', {
      conversationId: AISTUDIO_NEW_CHAT_ID,
      afterUserTurnKey: userTurnKey,
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(h.bridge.outcome()).toBeUndefined();
    page.finish('text');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(h.bridge.outcome()).toBeUndefined();
    page.save(PROMPT_ID);
    await vi.advanceTimersByTimeAsync(1_000);
    const reply = h.bridge.outcome();
    expect(reply).toMatchObject({
      ok: true,
      data: {
        status: 'complete',
        conversation: {
          conversationId: PROMPT_ID,
          url: `https://aistudio.google.com/prompts/${PROMPT_ID}`,
        },
      },
    });
    const turnKey = reply?.ok ? (reply.data as { assistantTurnKey: string }).assistantTurnKey : '';

    for (const conversationId of [PROMPT_ID, AISTUDIO_NEW_CHAT_ID]) {
      const read = await h.run('turns.read', { conversationId, assistantTurnKey: turnKey });
      expect(read).toMatchObject({
        ok: true,
        data: {
          markdown: 'The sky is blue because of **Rayleigh** scattering.\n\n- short waves',
          thoughts: '### Recalling light scattering\n\nShort wavelengths scatter more.',
          files: [],
        },
      });
    }
    expect(
      errorCode(
        await h.run('turns.read', { conversationId: 'someOtherPromptId123', latest: true }),
      ),
    ).toBe('unverified');
  });

  it('refuses to send over a draft or while a run goes', async () => {
    mountAiStudioChat();
    const h = createAiStudioHarness();
    bridge = h.bridge;
    const area = document.querySelector<HTMLTextAreaElement>('ms-prompt-box textarea')!;
    area.value = 'half typed';
    expect(errorCode(await h.run('composer.send', { text: 'hi' }))).toBe('composer-busy');
    area.value = '';
    await h.run('composer.send', { text: 'first' });
    expect(errorCode(await h.run('composer.send', { text: 'second' }))).toBe('composer-busy');
  });

  it('attaches through the hidden file input', async () => {
    mountAiStudioChat();
    const bytes = new TextEncoder().encode('notes');
    const h = createAiStudioHarness(bytes);
    bridge = h.bridge;
    const outcome = await h.run('composer.attach', {
      blobs: [await blobRefFor('notes.txt', bytes, 'text/plain')],
    });
    expect(outcome).toMatchObject({
      ok: true,
      data: { attached: [{ name: 'notes.txt', method: 'input' }], evidence: { previewSeen: true } },
    });
    expect(document.querySelector('ms-prompt-media[title="notes.txt"]')).not.toBeNull();
  });

  it.each([
    ['image', 'image/jpeg', /^Generated Image December 09, 2026 - 11:22PM\.jpg$/],
    ['video', 'video/mp4', /^video-1\.mp4$/],
  ] as const)(
    'reads %s media as a candidate and downloads its blob: bytes',
    async (kind, mime, name) => {
      const page = mountAiStudioChat({ kind });
      const h = createAiStudioHarness();
      bridge = h.bridge;
      const bytes = new Uint8Array([1, 2, 3, 4, 5]);
      const fetchMock = vi.fn(
        async () => new Response(bytes, { headers: { 'Content-Type': mime } }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const sent = await h.run('composer.send', { text: 'Make it' });
      page.finish(kind);
      page.save(PROMPT_ID);
      const key = sent?.ok ? (sent.data as { userTurnKey: string }).userTurnKey : '';
      const reply = await h.run('turns.waitReply', {
        conversationId: AISTUDIO_NEW_CHAT_ID,
        afterUserTurnKey: key,
        stableMs: 500,
      });
      const turnKey = reply?.ok
        ? (reply.data as { assistantTurnKey: string }).assistantTurnKey
        : '';
      const read = await h.run('turns.read', {
        conversationId: AISTUDIO_NEW_CHAT_ID,
        assistantTurnKey: turnKey,
      });
      expect(read).toMatchObject({
        ok: true,
        data: { files: [{ kind: 'media', label: expect.stringMatching(name) }] },
      });
      const candidate = read?.ok ? (read.data as { files: unknown[] }).files[0] : null;
      const file = await h.run('files.download', {
        conversationId: AISTUDIO_NEW_CHAT_ID,
        assistantTurnKey: turnKey,
        candidate,
      });
      expect(file).toMatchObject({
        ok: true,
        data: { name: expect.stringMatching(name), mime, size: 5, blobId: 'up-1' },
      });
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/^blob:https:\/\/aistudio\.google\.com\//),
      );
      expect(h.uploads).toEqual([expect.objectContaining({ mime, bytes: 5 })]);
    },
  );

  it('fails reply-failed when a run ends with nothing', async () => {
    mountAiStudioChat();
    const h = createAiStudioHarness();
    bridge = h.bridge;
    const sent = await h.run('composer.send', { text: 'x' });
    const key = sent?.ok ? (sent.data as { userTurnKey: string }).userTurnKey : '';
    h.bridge.start('turns.waitReply', {
      conversationId: AISTUDIO_NEW_CHAT_ID,
      afterUserTurnKey: key,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    document.querySelector('ms-run-button button')!.innerHTML = '<span> Run </span>';
    await vi.advanceTimersByTimeAsync(3_000);
    expect(errorCode(h.bridge.outcome())).toBe('reply-failed');
  });
});

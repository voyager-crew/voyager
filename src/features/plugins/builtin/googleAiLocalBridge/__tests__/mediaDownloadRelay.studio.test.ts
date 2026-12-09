// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://flow.google.com/project/11111111-2222-3333-4444-555555555555" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MediaFetchDeps } from '@/pages/background/bridge/bridgeMediaFetch';

import { type RelaySetup, setupBackgroundRelay } from './mediaRelayHarness';

vi.mock('webextension-polyfill', () => ({
  default: { runtime: { sendMessage: vi.fn(async () => undefined) } },
}));

describe('Background media relay: grants and NotebookLM Studio audio', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('asks for the grant when a redirect lands on a media host still waiting for it', async () => {
    const m4a = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);
    const fetchMock = vi.fn(async () => {
      const response = new Response(m4a, { status: 200, headers: { 'Content-Type': 'audio/mp4' } });
      Object.defineProperty(response, 'url', {
        value: 'https://drum.usercontent.google.com/download/audio?id=1',
      });
      return response;
    });
    const asked: string[][] = [];
    const t = await setupBackgroundRelay(fetchMock as unknown as typeof fetch, async (origins) => {
      asked.push([...origins]);
      return false;
    });
    const reply = await t.relay.fetchAndUpload(t.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-1',
      url: 'https://lh3.googleusercontent.com/notebooklm/AB12=dv-mp2?authuser=0',
    });
    expect(reply).toMatchObject({
      ok: false,
      error: {
        code: 'permission-missing',
        details: { origin: 'https://*.usercontent.google.com/*' },
      },
    });
    expect(asked).toEqual([['https://*.usercontent.google.com/*']]);
    expect(t.client.blobCreate).not.toHaveBeenCalled();
  });

  describe('NotebookLM Studio audio capture', () => {
    const notebook = '66666666-7777-8888-9999-aaaaaaaaaaaa';
    const studioSetup = (captureStudio: MediaFetchDeps['captureStudio']): RelaySetup => ({
      site: 'notebooklm',
      pageUrl: `https://notebook.google.com/notebook/${notebook}`,
      params: {
        conversationId: notebook,
        assistantTurnKey: 'nb-studio',
        candidate: { kind: 'button', label: 'Overview', controlRef: 'nb:audio:0' },
      },
      captureStudio,
    });
    const nonce = 'Zq3vYH0xk2Fd8aW1pL6sTg9b';
    const audioUrl = 'https://lh3.googleusercontent.com/notebooklm/AB12=dv-mp2?authuser=0';
    const okFetch = () =>
      vi.fn(
        async (_url: string | URL | Request, _init?: RequestInit) =>
          new Response(new Uint8Array([1, 2, 3, 4]), {
            status: 200,
            headers: { 'Content-Type': 'audio/mp4' },
          }),
      );

    it('fetches the address the marked Download item opened, not the caller URL', async () => {
      const capture = vi.fn(async () => ({ kind: 'captured' as const, url: audioUrl }));
      const fetchMock = okFetch();
      const t = await setupBackgroundRelay(
        fetchMock as unknown as typeof fetch,
        undefined,
        studioSetup(capture),
      );
      const reply = await t.relay.fetchAndUpload(t.sender, {
        taskId: 'T-media-1',
        docNonce: 'doc-1',
        url: 'https://drive.usercontent.google.com/forged-private-file',
        studioCaptureNonce: nonce,
      });
      expect(reply).toMatchObject({ ok: true, file: { mime: 'audio/mp4' } });
      // Opening the card's menu is a page event, so the dispatcher leased the page for it.
      expect((await t.store.getTask('T-media-1'))?.leaseId).toEqual(expect.any(String));
      expect(capture).toHaveBeenCalledWith(t.tab.id, nonce, 3_000);
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([audioUrl]);
    });

    it('starts no fetch when the task is stopped while the item is clicked', async () => {
      const fetchMock = okFetch();
      let stop: () => Promise<void> = async () => {};
      const capture = vi.fn(async () => {
        await stop();
        return { kind: 'captured' as const, url: audioUrl };
      });
      const t = await setupBackgroundRelay(
        fetchMock as unknown as typeof fetch,
        undefined,
        studioSetup(capture),
      );
      stop = async () => {
        await t.store.updateTask('T-media-1', { cancelling: 'cancelled' });
      };
      const reply = await t.relay.fetchAndUpload(t.sender, {
        taskId: 'T-media-1',
        docNonce: 'doc-1',
        url: '',
        studioCaptureNonce: nonce,
      });
      expect(!reply.ok && reply.error.code).toBe('cancelled');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses when the item opened nothing, and never captures with a malformed nonce', async () => {
      const fetchMock = okFetch();
      const capture = vi.fn(async () => ({ kind: 'not-opened' as const }));
      const t = await setupBackgroundRelay(
        fetchMock as unknown as typeof fetch,
        undefined,
        studioSetup(capture),
      );
      const nothing = await t.relay.fetchAndUpload(t.sender, {
        taskId: 'T-media-1',
        docNonce: 'doc-1',
        url: '',
        studioCaptureNonce: nonce,
      });
      expect(!nothing.ok && nothing.error.code).toBe('unsupported-data');

      capture.mockClear();
      const malformed = await t.relay.fetchAndUpload(t.sender, {
        taskId: 'T-media-1',
        docNonce: 'doc-1',
        url: '',
        studioCaptureNonce: '"] , *',
      });
      expect(!malformed.ok && malformed.error.code).toBe('bad-request');
      expect(capture).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses Studio capture on a site that has no Studio cards', async () => {
      const capture = vi.fn(async () => ({ kind: 'captured' as const, url: audioUrl }));
      const t = await setupBackgroundRelay(okFetch() as unknown as typeof fetch, undefined, {
        captureStudio: capture,
      });
      const reply = await t.relay.fetchAndUpload(t.sender, {
        taskId: 'T-media-1',
        docNonce: 'doc-1',
        url: '',
        studioCaptureNonce: nonce,
      });
      expect(!reply.ok && reply.error.code).toBe('bad-request');
      expect(capture).not.toHaveBeenCalled();
    });
  });
});

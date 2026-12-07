// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://flow.google.com/project/11111111-2222-3333-4444-555555555555" }
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_ATTACHMENT_BYTES, type ValidatedBridgeTask } from '@/features/bridge/protocol';
import { fakeServer, fakeTabs, testArea } from '@/pages/background/bridge/__tests__/bridgeTestKit';
import { createBlobUploadRelay } from '@/pages/background/bridge/bridgeBlobUpload';
import { createBridgeDispatcher } from '@/pages/background/bridge/bridgeDispatcher';
import {
  createMediaFetchRelay,
  readBoundedBytes,
  parseAllowedMediaFetchUrl,
} from '@/pages/background/bridge/bridgeMediaFetch';
import { createBridgeTabs } from '@/pages/background/bridge/bridgeTabs';
import { createBridgeTaskStore } from '@/pages/background/bridge/bridgeTaskStore';
import { createPageLeaseArbiter } from '@/pages/background/bridge/pageLease';

import {
  createBlobWriter,
  createMediaFetcher,
  downloadUrlToBlob,
  encodeBase64,
  sha256OfBytes,
} from '../shared/blobRelay';
import { createSiteOpContext, defaultSiteOpEnvironment } from '../shared/opContext';

vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: {
      sendMessage: vi.fn(async () => undefined),
    },
  },
}));

describe('Background media fetch & shared downloadUrlToBlob', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function setupBackgroundRelay(fetchImpl: typeof fetch) {
    const session = testArea();
    const store = createBridgeTaskStore({ session, local: testArea() });
    const page = fakeTabs();
    const server = fakeServer();
    const clock = 1_800_000_000_000;
    const now = () => clock;
    const lease = createPageLeaseArbiter({
      area: session,
      ready: async () => {},
      probe: async () => 'no-answer',
      now,
    });
    const connection = async () => ({ serverId: 'srv-a', port: 47321, token: 't' });
    const dispatcher = createBridgeDispatcher({
      store,
      lease,
      policy: { checkOp: async () => null, refreshIfOld: async () => {} },
      tabs: createBridgeTabs({ store, api: page.api, now }),
      client: server.client,
      connection,
      ready: async () => {},
      now,
    });

    const stored: Buffer[] = [];
    const client = {
      blobCreate: vi.fn(async () => ({
        ok: true as const,
        status: 200,
        data: { blobId: 'blob-media-1' },
      })),
      blobWrite: vi.fn(async (_c: unknown, chunk: { base64: string }) => {
        stored.push(Buffer.from(chunk.base64, 'base64'));
        return { ok: true as const, status: 200, data: { received: true } };
      }),
      blobCommit: vi.fn(async () => {
        const whole = Buffer.concat(stored);
        return {
          ok: true as const,
          status: 200,
          data: {
            blobId: 'blob-media-1',
            size: whole.length,
            sha256: createHash('sha256').update(whole).digest('hex'),
          },
        };
      }),
    };
    const relay = createMediaFetchRelay({
      store,
      client,
      connection,
      ready: async () => {},
      fetch: fetchImpl,
      now,
    });
    // Also ensure blobUpload is unaffected when not used
    createBlobUploadRelay({ store, client, connection, ready: async () => {}, now });

    const tab = page.addTab({
      url: 'https://flow.google.com/project/11111111-2222-3333-4444-555555555555',
    });
    await store.setTab({
      tabId: tab.id,
      jobId: 'J1',
      openedAt: clock,
      docNonce: 'doc-1',
      site: 'flow',
    });
    const task: ValidatedBridgeTask = {
      taskId: 'T-media-1',
      jobId: 'J1',
      op: 'files.download',
      opVersion: 1,
      params: {
        conversationId: '11111111-2222-3333-4444-555555555555',
        assistantTurnKey: 'flow-gen-0-1',
        candidate: {
          kind: 'media',
          label: 'Flow video 1',
          href: 'https://storage.googleapis.com/flow-assets/clip.mp4',
          controlRef: 'flow:media:0',
        },
      },
      deadlineMs: 300_000,
      issuedAt: 0,
    };
    await dispatcher.onTask(task);
    const sender = {
      id: chrome.runtime.id,
      frameId: 0,
      tab: {
        id: tab.id,
        url: 'https://flow.google.com/project/11111111-2222-3333-4444-555555555555',
      },
      url: 'https://flow.google.com/project/11111111-2222-3333-4444-555555555555',
    } as chrome.runtime.MessageSender;

    return { relay, sender, tab, client, stored };
  }

  it('streams remote Google CDN video/audio bytes into voyager serve blobs and handles credentials fallback', async () => {
    const mp4Bytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50]);
    const sha = createHash('sha256').update(mp4Bytes).digest('hex');

    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.credentials === 'include') {
        return new Response('forbidden', { status: 403 });
      }
      return new Response(mp4Bytes, {
        status: 200,
        headers: { 'Content-Type': 'video/mp4' },
      });
    });

    const t = await setupBackgroundRelay(fetchMock as unknown as typeof fetch);
    const reply = await t.relay.fetchAndUpload(t.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-1',
      url: 'https://storage.googleapis.com/flow-assets/clip.mp4',
      name: 'Flow video 1',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe('manual');
    expect(reply).toEqual({
      ok: true,
      file: {
        name: 'clip.mp4',
        size: mp4Bytes.length,
        sha256: sha,
        mime: 'video/mp4',
        blobId: 'blob-media-1',
      },
    });
    expect(Buffer.concat(t.stored)).toEqual(Buffer.from(mp4Bytes));

    // Rejects unauthorized sender / wrong docNonce / disallowed host
    const wrongNonce = await t.relay.fetchAndUpload(t.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-wrong',
      url: 'https://storage.googleapis.com/flow-assets/clip.mp4',
    });
    expect(!wrongNonce.ok && wrongNonce.error.code).toBe('unauthorized');
  });

  it('enforces allowed hosts and MAX_ATTACHMENT_BYTES in background media relay', async () => {
    const oversizedFetch = vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: {
            'Content-Type': 'audio/wav',
            'Content-Length': String(MAX_ATTACHMENT_BYTES + 1),
          },
        }),
    );
    const t = await setupBackgroundRelay(oversizedFetch as unknown as typeof fetch);

    const badHost = await t.relay.fetchAndUpload(t.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-1',
      url: 'https://evil.example.com/track.wav',
    });
    expect(!badHost.ok && badHost.error.code).toBe('unsupported-data');

    const tooLarge = await t.relay.fetchAndUpload(t.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-1',
      url: 'https://abc.scf.usercontent.goog/stem.wav',
    });
    expect(!tooLarge.ok && tooLarge.error.code).toBe('attachment-too-large');
  });

  it('rejects non-default ports, blocks SSRF redirects before fetching target, and strips credentials cross-origin', async () => {
    const mp4Bytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);
    const sha = createHash('sha256').update(mp4Bytes).digest('hex');

    // (a) Non-default port rejected before fetch
    const portFetch = vi.fn();
    const portCase = await setupBackgroundRelay(portFetch as unknown as typeof fetch);
    const portReply = await portCase.relay.fetchAndUpload(portCase.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-1',
      url: 'https://storage.googleapis.com:8443/flow-assets/clip.mp4',
    });
    expect(!portReply.ok && portReply.error.code).toBe('unsupported-data');
    expect(portFetch).not.toHaveBeenCalled();

    // (b) Redirect to localhost or http:// rejected BEFORE issuing next fetch
    const ssrfFetch = vi.fn(
      async () =>
        new Response(null, { status: 302, headers: { Location: 'https://127.0.0.1/secret' } }),
    );
    const ssrfCase = await setupBackgroundRelay(ssrfFetch as unknown as typeof fetch);
    const ssrfReply = await ssrfCase.relay.fetchAndUpload(ssrfCase.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-1',
      url: 'https://storage.googleapis.com/flow-assets/redirect.mp4',
    });
    expect(!ssrfReply.ok && ssrfReply.error.code).toBe('unsupported-data');
    expect(ssrfFetch).toHaveBeenCalledTimes(1);

    // (c) Cross-origin redirect strips credentials: 'include' -> 'omit'
    const crossOriginFetch = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      if (String(url).startsWith('https://flow.google.com/')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://storage.googleapis.com/flow-assets/clip.mp4' },
        });
      }
      return new Response(mp4Bytes, { status: 200, headers: { 'Content-Type': 'video/mp4' } });
    });
    const crossCase = await setupBackgroundRelay(crossOriginFetch as unknown as typeof fetch);
    const crossReply = await crossCase.relay.fetchAndUpload(crossCase.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-1',
      url: 'https://flow.google.com/media/1',
    });
    expect(crossReply).toEqual({
      ok: true,
      file: {
        name: 'clip.mp4',
        size: mp4Bytes.length,
        sha256: sha,
        mime: 'video/mp4',
        blobId: 'blob-media-1',
      },
    });
    expect(crossOriginFetch).toHaveBeenCalledTimes(2);
    expect(crossOriginFetch.mock.calls[0]?.[1]).toMatchObject({
      credentials: 'include',
      redirect: 'manual',
    });
    expect(crossOriginFetch.mock.calls[1]?.[1]).toMatchObject({
      credentials: 'omit',
      redirect: 'manual',
    });

    // (d) Chrome MV3 opaque redirects have no pre-validatable Location.
    const opaqueFetch = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        ({ type: 'opaqueredirect', status: 0, headers: new Headers() }) as unknown as Response,
    );
    const opaqueCase = await setupBackgroundRelay(opaqueFetch as unknown as typeof fetch);
    const opaqueReply = await opaqueCase.relay.fetchAndUpload(opaqueCase.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-1',
      url: 'https://flow.google.com/media/opaque',
    });
    expect(opaqueReply).toMatchObject({
      ok: false,
      error: {
        code: 'unsupported-data',
        message: 'Opaque media redirect target cannot be verified.',
      },
    });
    expect(opaqueFetch).toHaveBeenCalledTimes(1);
    expect(opaqueFetch.mock.calls[0]?.[1]?.redirect).toBe('manual');
    expect(opaqueCase.client.blobCreate).not.toHaveBeenCalled();

    // (e) A readable, validated redirect to the Google video CDN is allowed.
    const googlevideoFetch = vi.fn(async (url: string | URL | Request) => {
      if (String(url).startsWith('https://flow.google.com/')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://media.googlevideo.com/videoplayback?id=abc' },
        });
      }
      return new Response(mp4Bytes, { status: 200, headers: { 'Content-Type': 'video/mp4' } });
    });
    const gvCase = await setupBackgroundRelay(googlevideoFetch as unknown as typeof fetch);
    const gvReply = await gvCase.relay.fetchAndUpload(gvCase.sender, {
      taskId: 'T-media-1',
      docNonce: 'doc-1',
      url: 'https://flow.google.com/asb/asset-1=mm,22,15',
    });
    expect(gvReply).toMatchObject({
      ok: true,
      file: { mime: 'video/mp4', sha256: sha, blobId: 'blob-media-1' },
    });
  });

  it('reuses a single body chunk without a second payload buffer and enforces the stream cap', async () => {
    const chunk = new Uint8Array([1, 2, 3]);
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(chunk);
          controller.close();
        },
      }),
    );
    expect(await readBoundedBytes(response)).toBe(chunk);
    const large = new Uint8Array(MAX_ATTACHMENT_BYTES);
    const overflow = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(large);
          controller.enqueue(chunk);
          controller.close();
        },
      }),
    );
    expect(await readBoundedBytes(overflow)).toBe('too-large');
  });

  it('accepts only known media hosts, not arbitrary Google API endpoints', () => {
    expect(
      parseAllowedMediaFetchUrl('https://storage.googleapis.com/media/clip.mp4'),
    ).not.toBeNull();
    expect(parseAllowedMediaFetchUrl('https://media.googlevideo.com/clip.mp4')).not.toBeNull();
    expect(parseAllowedMediaFetchUrl('https://scf.usercontent.goog/stem.mp3')).not.toBeNull();
    expect(parseAllowedMediaFetchUrl('https://drive.googleapis.com/file')).toBeNull();
    expect(parseAllowedMediaFetchUrl('https://storage.googleapis.com.example.com/file')).toBeNull();
  });

  it('writes declared-length chunks directly into one bounded buffer and rejects inconsistent lengths', async () => {
    const response = (length: number) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2]));
            controller.enqueue(new Uint8Array([3, 4]));
            controller.close();
          },
        }),
        { headers: { 'Content-Length': String(length) } },
      );
    expect(await readBoundedBytes(response(4))).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(await readBoundedBytes(response(3))).toBe('length-mismatch');
    expect(await readBoundedBytes(response(5))).toBe('length-mismatch');
  });

  it('downloadUrlToBlob handles blob: URLs in page context and https: URLs via gv.bridge.media.fetch', async () => {
    const ctx = createSiteOpContext({
      taskId: 't-dl',
      op: 'files.download',
      grant: { docNonce: 'doc-1', deadline: Date.now() + 30_000 },
      interactive: false,
      env: defaultSiteOpEnvironment(),
      siteLabel: 'Flow Music',
    });

    const wavBytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);
    const wavSha = await sha256OfBytes(wavBytes);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(wavBytes, { status: 200, headers: { 'Content-Type': 'audio/wav' } }),
      ),
    );

    const sent: Record<string, unknown>[] = [];
    const send = async (msg: Record<string, unknown>) => {
      sent.push(msg);
      if (msg.type === 'gv.bridge.blob.create') return { ok: true, blobId: 'b-blob' };
      if (msg.type === 'gv.bridge.blob.write') return { ok: true };
      if (msg.type === 'gv.bridge.blob.commit') {
        return { ok: true, blobId: 'b-blob', size: wavBytes.length, sha256: wavSha };
      }
      if (msg.type === 'gv.bridge.media.fetch') {
        return {
          ok: true,
          file: {
            name: 'stem.mp3',
            size: 4,
            sha256: 'a'.repeat(64),
            mime: 'audio/mpeg',
            blobId: 'b-remote',
          },
        };
      }
      return undefined;
    };

    const blobRes = await downloadUrlToBlob(
      ctx,
      'blob:https://www.flowmusic.app/1234',
      'track',
      createBlobWriter(send, 't-dl'),
      'Flow Music',
      null,
      createMediaFetcher(send, 't-dl'),
    );
    expect(blobRes).toMatchObject({
      blobId: 'b-blob',
      size: wavBytes.length,
      sha256: wavSha,
      mime: 'audio/wav',
    });

    const remoteRes = await downloadUrlToBlob(
      ctx,
      'https://cdn.scf.usercontent.goog/stem.mp3',
      'stem',
      createBlobWriter(send, 't-dl'),
      'Flow Music',
      null,
      createMediaFetcher(send, 't-dl'),
    );
    expect(remoteRes).toMatchObject({
      blobId: 'b-remote',
      name: 'stem.mp3',
      mime: 'audio/mpeg',
    });
    expect(encodeBase64(wavBytes).length).toBeGreaterThan(0);
    ctx.dispose();
  });
});

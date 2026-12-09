/** A background media relay with one running `files.download` task, for the relay tests. */
import { createHash } from 'node:crypto';
import { vi } from 'vitest';

import { type FilesDownloadParams, type ValidatedBridgeTask } from '@/features/bridge/protocol';
import { fakeServer, fakeTabs, testArea } from '@/pages/background/bridge/__tests__/bridgeTestKit';
import { createBlobUploadRelay } from '@/pages/background/bridge/bridgeBlobUpload';
import { createBridgeDispatcher } from '@/pages/background/bridge/bridgeDispatcher';
import {
  type MediaFetchDeps,
  createMediaFetchRelay,
} from '@/pages/background/bridge/bridgeMediaFetch';
import { createBridgeTabs } from '@/pages/background/bridge/bridgeTabs';
import { createBridgeTaskStore } from '@/pages/background/bridge/bridgeTaskStore';
import { createPageLeaseArbiter } from '@/pages/background/bridge/pageLease';

export interface RelaySetup {
  readonly site?: 'flow' | 'notebooklm';
  readonly pageUrl?: string;
  readonly params?: FilesDownloadParams;
  readonly captureStudio?: MediaFetchDeps['captureStudio'];
}

export async function setupBackgroundRelay(
  fetchImpl: typeof fetch,
  hasHostAccess: (origins: readonly string[]) => Promise<boolean> = async () => true,
  setup: RelaySetup = {},
) {
  const pageUrl =
    setup.pageUrl ?? 'https://flow.google.com/project/11111111-2222-3333-4444-555555555555';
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
    hasHostAccess,
    ...(setup.captureStudio ? { captureStudio: setup.captureStudio } : {}),
  });
  // Also ensure blobUpload is unaffected when not used
  createBlobUploadRelay({ store, client, connection, ready: async () => {}, now });

  const tab = page.addTab({ url: pageUrl });
  await store.setTab({
    tabId: tab.id,
    jobId: 'J1',
    openedAt: clock,
    docNonce: 'doc-1',
    site: setup.site ?? 'flow',
  });
  const task: ValidatedBridgeTask = {
    taskId: 'T-media-1',
    jobId: 'J1',
    op: 'files.download',
    opVersion: 1,
    params: setup.params ?? {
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
    tab: { id: tab.id, url: pageUrl },
    url: pageUrl,
  } as chrome.runtime.MessageSender;

  return { relay, sender, tab, client, stored, store };
}

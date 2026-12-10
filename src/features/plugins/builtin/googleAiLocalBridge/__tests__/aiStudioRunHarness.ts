/**
 * A bridge harness for AI Studio runs whose background side accepts uploads
 * (`gv.bridge.blob.*`) and serves attachment bytes (`gv.bridge.blob.read`).
 */
import type { OpName } from '@/features/bridge/protocol';

import { AISTUDIO_BRIDGE_CONFIG } from '../aistudio';
import { encodeBase64, sha256OfBytes } from '../shared/blobRelay';
import { type SiteHarness, createSiteHarness, untilSettled } from './siteHarness';

export interface Uploaded {
  readonly name: string;
  readonly mime: string;
  bytes: number;
  readonly sha256: string;
}

export function createAiStudioHarness(attachment?: Uint8Array): {
  readonly bridge: SiteHarness;
  readonly uploads: Uploaded[];
  run(op: OpName, params: unknown): Promise<ReturnType<SiteHarness['outcome']>>;
} {
  const uploads: Uploaded[] = [];
  const bridge = createSiteHarness(AISTUDIO_BRIDGE_CONFIG, (msg) => {
    if (msg.type === 'gv.bridge.blob.read' && attachment) {
      return { ok: true, base64: encodeBase64(attachment) };
    }
    if (msg.type === 'gv.bridge.blob.create') {
      uploads.push({
        name: String(msg.name),
        mime: String(msg.mime),
        bytes: 0,
        sha256: String(msg.sha256),
      });
      return { ok: true, blobId: `up-${uploads.length}` };
    }
    if (msg.type === 'gv.bridge.blob.write') {
      uploads[uploads.length - 1].bytes += atob(String(msg.base64)).length;
      return { ok: true };
    }
    if (msg.type === 'gv.bridge.blob.commit') {
      const last = uploads[uploads.length - 1];
      return { ok: true, blobId: msg.blobId, size: last.bytes, sha256: last.sha256 };
    }
    return undefined;
  });
  return {
    bridge,
    uploads,
    async run(op, params) {
      bridge.start(op, params);
      await untilSettled(() => Boolean(bridge.outcome()));
      return bridge.outcome();
    },
  };
}

export async function blobRefFor(name: string, bytes: Uint8Array, mime: string) {
  return { blobId: 'att-1', name, size: bytes.length, sha256: await sha256OfBytes(bytes), mime };
}

import { isExtensionContextInvalidatedError } from '@/core/utils/extensionContext';
import { type BridgeError, bridgeError } from '@/features/bridge/protocol';
import type {
  BridgeBlobCommitMessage,
  BridgeBlobCreateMessage,
  BridgeBlobReadMessage,
  BridgeBlobWriteMessage,
} from '@/features/bridge/runtimeMessages';

import { type BlobChunkReader, readBlobReply } from './blobBytes';
import {
  type BlobWriter,
  readBlobCommitReply,
  readBlobCreateReply,
  readBlobWriteReply,
} from './blobUpload';
import { getDocNonce } from './docIdentity';

export type RuntimeSend = (message: Record<string, unknown>) => Promise<unknown>;

type TaskFields = 'taskId' | 'docNonce';
type BlobRequest =
  | Omit<BridgeBlobReadMessage, TaskFields>
  | Omit<BridgeBlobCreateMessage, TaskFields>
  | Omit<BridgeBlobWriteMessage, TaskFields>
  | Omit<BridgeBlobCommitMessage, TaskFields>;

/** Send once. Every read and write belongs to the same task and live document. */
function bindBlobTask(send: RuntimeSend, taskId: string) {
  return async <T>(
    message: BlobRequest,
    read: (raw: unknown) => T,
  ): Promise<T | { ok: false; error: BridgeError }> => {
    try {
      return read(await send({ ...message, taskId, docNonce: getDocNonce() }));
    } catch (error) {
      return {
        ok: false,
        error: bridgeError(
          isExtensionContextInvalidatedError(error) ? 'extension-reloaded' : 'server-unreachable',
          message.type === 'gv.bridge.blob.read'
            ? 'The attachment could not be read from the extension.'
            : 'The download could not be handed to the extension.',
        ),
      };
    }
  };
}

export function createBlobChunkReader(send: RuntimeSend, taskId: string): BlobChunkReader {
  const relay = bindBlobTask(send, taskId);
  return (blobId, offset, length) =>
    relay({ type: 'gv.bridge.blob.read', blobId, offset, length }, readBlobReply);
}

export function createBlobWriter(send: RuntimeSend, taskId: string): BlobWriter {
  const relay = bindBlobTask(send, taskId);
  return {
    create: (meta) => relay({ type: 'gv.bridge.blob.create', ...meta }, readBlobCreateReply),
    write: (blobId, offset, base64) =>
      relay({ type: 'gv.bridge.blob.write', blobId, offset, base64 }, readBlobWriteReply),
    commit: (blobId) => relay({ type: 'gv.bridge.blob.commit', blobId }, readBlobCommitReply),
  };
}

/**
 * Shared chunked blob relay & page-context media download helpers for Google AI bridges.
 * Reuses `chatgptLocalBridge`'s chunked `blobBytes` + `blobUpload` primitives.
 */
import { isExtensionContextInvalidatedError } from '@/core/utils/extensionContext';
import {
  fetchImageViaExtensionRuntime,
  fetchLocalBlobUrlBytes,
  parseAllowedRuntimeImageUrl,
} from '@/core/utils/runtimeImageFetch';
import {
  type BridgeError,
  type FilesDownloadResult,
  MAX_ATTACHMENT_BYTES,
  bridgeError,
} from '@/features/bridge/protocol';

import { getDocNonce } from '../../chatgptLocalBridge/docIdentity';
import {
  BLOB_CHUNK_BYTES,
  type BlobChunkReader,
  fetchBlobFile,
  readBlobReply,
  sha256OfBytes,
} from '../../chatgptLocalBridge/ops/blobBytes';
import {
  type BlobWriter,
  type UploadedFileMeta,
  encodeBase64,
  readBlobCommitReply,
  readBlobCreateReply,
  readBlobWriteReply,
  uploadBlob,
} from '../../chatgptLocalBridge/ops/blobUpload';
import type { OpContext } from './opContext';

export {
  BLOB_CHUNK_BYTES,
  encodeBase64,
  fetchBlobFile,
  readBlobCommitReply,
  readBlobCreateReply,
  readBlobReply,
  readBlobWriteReply,
  sha256OfBytes,
  uploadBlob,
};
export type { BlobChunkReader, BlobWriter, UploadedFileMeta };

export type RuntimeSend = (message: Record<string, unknown>) => Promise<unknown>;
export interface MediaFetchOptions {
  /** NotebookLM Studio audio: the nonce marking the open menu's Download item. */
  readonly studioCaptureNonce?: string;
}
export type MediaFetcher = (
  ctx: OpContext,
  url: string,
  name: string,
  options?: MediaFetchOptions,
) => Promise<FilesDownloadResult | null>;

const FALLBACK_MIME = 'application/octet-stream';
const MAX_MIME = 255;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseFilesDownloadResult(raw: unknown): FilesDownloadResult | null {
  if (!isRecord(raw)) return null;
  const { name, size, sha256, mime, blobId, path } = raw;
  if (
    typeof name !== 'string' ||
    typeof size !== 'number' ||
    typeof sha256 !== 'string' ||
    typeof mime !== 'string'
  ) {
    return null;
  }
  if (typeof blobId === 'string') return { name, size, sha256, mime, blobId };
  if (typeof path === 'string') return { name, size, sha256, mime, path };
  return null;
}

/** Create a background media fetch relay that downloads remote HTTPS media into a blob. */
export function createMediaFetcher(send: RuntimeSend, taskId: string): MediaFetcher {
  return async (ctx, url, name, options) => {
    let reply: unknown;
    try {
      reply = await send({
        type: 'gv.bridge.media.fetch',
        taskId,
        docNonce: getDocNonce(),
        url,
        name,
        ...(options?.studioCaptureNonce !== undefined
          ? { studioCaptureNonce: options.studioCaptureNonce }
          : {}),
      });
    } catch (error) {
      if (isExtensionContextInvalidatedError(error)) {
        ctx.fail('extension-reloaded', 'The extension was reloaded.');
      }
      return null;
    }
    if (ctx.signal.aborted) ctx.fail('cancelled', 'The download was stopped.');
    if (!isRecord(reply)) return null;
    if (reply.ok === true) {
      return parseFilesDownloadResult(reply.file);
    }
    if (reply.ok === false && isRecord(reply.error)) {
      const { code, message, details } = reply.error;
      if (typeof code === 'string' && typeof message === 'string') {
        ctx.fail(code as BridgeError['code'], message, isRecord(details) ? details : undefined);
      }
    }
    return null;
  };
}

/** Create a chunk reader that pulls attachment chunks from the background worker. */
export function createBlobChunkReader(send: RuntimeSend, taskId: string): BlobChunkReader {
  return async (blobId, offset, length) => {
    try {
      const reply = await send({
        type: 'gv.bridge.blob.read',
        taskId,
        docNonce: getDocNonce(),
        blobId,
        offset,
        length,
      });
      return readBlobReply(reply);
    } catch (error) {
      const reloaded = isExtensionContextInvalidatedError(error);
      return {
        ok: false,
        error: bridgeError(
          reloaded ? 'extension-reloaded' : 'server-unreachable',
          'The attachment could not be read from the extension.',
        ),
      };
    }
  };
}

/** Create a chunk writer that streams downloaded bytes to the background worker. */
export function createBlobWriter(send: RuntimeSend, taskId: string): BlobWriter {
  const relay = async <T>(
    message: Record<string, unknown>,
    read: (raw: unknown) => T,
    failed: (error: BridgeError) => T,
  ): Promise<T> => {
    try {
      return read(await send({ ...message, taskId, docNonce: getDocNonce() }));
    } catch (error) {
      const reloaded = isExtensionContextInvalidatedError(error);
      return failed(
        bridgeError(
          reloaded ? 'extension-reloaded' : 'server-unreachable',
          'The download could not be handed to the extension.',
        ),
      );
    }
  };
  const refused = (error: BridgeError) => ({ ok: false as const, error });
  return {
    create: (meta) =>
      relay({ type: 'gv.bridge.blob.create', ...meta }, readBlobCreateReply, refused),
    write: (blobId, offset, base64) =>
      relay({ type: 'gv.bridge.blob.write', blobId, offset, base64 }, readBlobWriteReply, refused),
    commit: (blobId) =>
      relay({ type: 'gv.bridge.blob.commit', blobId }, readBlobCommitReply, refused),
  };
}

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'md',
};

function sanitizeFileName(raw: string, mime: string, fallbackBase: string): string {
  const cleaned = raw.replace(/[/\\\0]/g, '_').trim();
  const base = cleaned || fallbackBase;
  const trimmed = base.slice(0, 240);
  if (/\.[a-z0-9]{1,8}$/i.test(trimmed)) return trimmed.slice(0, 255);
  const ext = MIME_EXTENSIONS[mime.toLowerCase()];
  return ext ? `${trimmed}.${ext}`.slice(0, 255) : trimmed.slice(0, 255);
}

function filenameFromUrl(url: string): string {
  try {
    const parsed = new URL(url, location.href);
    // A data: URL's "path" is its payload and a blob: URL's is an origin plus a UUID: no name in either.
    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') return '';
    const segment = parsed.pathname.split('/').filter(Boolean).at(-1);
    if (segment && !segment.startsWith('blob:') && segment.length <= 180) {
      return decodeURIComponent(segment);
    }
  } catch {
    // ignore
  }
  return '';
}

function decodeBase64Bytes(payload: string): Uint8Array {
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function dataUrlToBytes(url: string): { bytes: Uint8Array; mime: string } | null {
  const match = /^data:([^;,]+)?(?:;charset=[^;,]+)?(;base64)?,(.*)$/i.exec(url);
  if (!match) return null;
  const mime = (match[1] || FALLBACK_MIME).trim().slice(0, MAX_MIME);
  const isBase64 = Boolean(match[2]);
  const payload = match[3] ?? '';
  if (isBase64) return { bytes: decodeBase64Bytes(payload), mime };
  return { bytes: new TextEncoder().encode(decodeURIComponent(payload)), mime };
}

async function canvasImageBytes(
  image: HTMLImageElement,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (!image.complete || image.naturalWidth === 0 || image.naturalHeight === 0) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' } : null;
  } catch {
    return null;
  }
}

/**
 * Resolve bytes via `data:` decode, in-page `blob:` fetch, extension runtime
 * image relay (`gv.fetchImage` / `gv.fetchImageViaPage`), background media
 * fetch (`gv.bridge.media.fetch`), or loaded `<img>` canvas, then upload as a
 * chunked blob.
 */
/**
 * The page's own media host (Flow Music serves tracks from
 * media.flowmusic.app to www.flowmusic.app) is read with the page's fetch,
 * which the site's CORS already allows; the background relay only knows
 * Google's media hosts.
 */
async function fetchSameSiteBytes(
  url: string,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  let target: URL;
  try {
    target = new URL(url, location.href);
  } catch {
    return null;
  }
  const site = (host: string): string => host.split('.').slice(-2).join('.');
  if (target.protocol !== 'https:' || site(target.hostname) !== site(location.hostname)) {
    return null;
  }
  try {
    const response = await fetch(target.href, { credentials: 'omit' });
    if (!response.ok) return null;
    const blob = await response.blob();
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mime: (blob.type || FALLBACK_MIME).slice(0, MAX_MIME),
    };
  } catch {
    return null;
  }
}

export async function downloadUrlToBlob(
  ctx: OpContext,
  url: string,
  fallbackName: string,
  writer: BlobWriter,
  siteLabel: string,
  sourceElement?: HTMLElement | null,
  fetchMedia?: MediaFetcher,
): Promise<FilesDownloadResult> {
  let bytes: Uint8Array | null = null;
  let mime = FALLBACK_MIME;

  const decoded = url.startsWith('data:') ? dataUrlToBytes(url) : null;
  if (decoded) {
    bytes = decoded.bytes;
    mime = decoded.mime;
  } else if (url.startsWith('blob:')) {
    const blobData = await fetchLocalBlobUrlBytes(url);
    if (ctx.signal.aborted) ctx.fail('cancelled', 'The download was stopped.');
    if (blobData) {
      bytes = blobData.bytes;
      mime = blobData.mime;
    }
  } else {
    const tryImageRelay =
      parseAllowedRuntimeImageUrl(url, location.href) !== null &&
      !/\.(?:mp4|webm|mp3|wav|ogg|aac|flac|m4a)(?:$|[?#])/i.test(url);
    const fetched = tryImageRelay ? await fetchImageViaExtensionRuntime(url) : null;
    if (ctx.signal.aborted) ctx.fail('cancelled', 'The download was stopped.');
    const sameSite = fetched ? null : await fetchSameSiteBytes(url);
    if (ctx.signal.aborted) ctx.fail('cancelled', 'The download was stopped.');
    if (fetched) {
      bytes = decodeBase64Bytes(fetched.base64);
      mime = fetched.contentType.slice(0, MAX_MIME) || FALLBACK_MIME;
    } else if (sameSite) {
      bytes = sameSite.bytes;
      mime = sameSite.mime;
    } else if (fetchMedia) {
      const relayed = await fetchMedia(ctx, url, fallbackName);
      if (relayed) return relayed;
    }
    if (!bytes && sourceElement instanceof HTMLImageElement) {
      const fromCanvas = await canvasImageBytes(sourceElement);
      if (fromCanvas) {
        bytes = fromCanvas.bytes;
        mime = fromCanvas.mime;
      }
    }
  }

  if (!bytes) {
    ctx.fail('unsupported-data', `${siteLabel} could not read bytes for this download candidate.`, {
      url,
    });
  }
  if (bytes.length > MAX_ATTACHMENT_BYTES) {
    ctx.fail('attachment-too-large', `${fallbackName || 'File'} exceeds the download limit.`, {
      size: bytes.length,
      limit: MAX_ATTACHMENT_BYTES,
    });
  }

  const meta: UploadedFileMeta = {
    name: sanitizeFileName(filenameFromUrl(url) || fallbackName, mime, 'artifact'),
    size: bytes.length,
    sha256: await sha256OfBytes(bytes),
    mime: mime || FALLBACK_MIME,
  };
  const blobId = await uploadBlob(ctx, bytes, meta, writer);
  return { ...meta, blobId };
}

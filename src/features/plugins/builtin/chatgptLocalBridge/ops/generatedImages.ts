/**
 * The images ChatGPT generated in a turn, as `estuary` file candidates of
 * `turns.read`, and their bytes for `files.download` (#1128).
 *
 * The bytes come from the `<img>` the page already loaded, never from a new
 * request: a `blob:` source (what ChatGPT shows, measured December 2026) is
 * read back as it is, with its own type; any other source, or a blob the
 * extension may not read, is drawn onto a canvas and encoded as PNG, which
 * keeps the pixels but not the file's metadata. An image the canvas may not
 * read (another origin without CORS) fails that one download, and the reply
 * stays saved.
 */
import {
  type FileCandidate,
  type FilesDownloadParams,
  type FilesDownloadResult,
  MAX_ATTACHMENT_BYTES,
} from '@/features/bridge/protocol';

import type { OpContext } from '../opContext';
import { sha256OfBytes } from './blobBytes';
import { type BlobWriter, uploadBlob } from './blobUpload';
import { findReplyByKey, generatedImagesOf, settledConversationId } from './pageReaders';

const FALLBACK_STEM = 'chatgpt-image';
const MAX_STEM = 200;
const PNG_MIME = 'image/png';
const BLOB_SCHEME = 'blob:';
const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** ChatGPT's file id from the image's `?id=file_…`, else a stem by its position. */
function imageStem(src: string, index: number): string {
  let id = '';
  try {
    id = new URL(src, location.href).searchParams.get('id') ?? '';
  } catch {
    id = '';
  }
  const clean = id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, MAX_STEM);
  return clean || `${FALLBACK_STEM}-${index + 1}`;
}

/** The turn's generated images in page order, once per source, with their file stems. */
function uniqueImages(
  generated: readonly HTMLImageElement[],
): { image: HTMLImageElement; stem: string }[] {
  const seen = new Set<string>();
  const images: { image: HTMLImageElement; stem: string }[] = [];
  for (const image of generated) {
    if (seen.has(image.src)) continue;
    seen.add(image.src);
    images.push({ image, stem: imageStem(image.src, images.length) });
  }
  return images;
}

export function generatedImageCandidates(generated: readonly HTMLImageElement[]): FileCandidate[] {
  return uniqueImages(generated).map(({ image, stem }) => ({
    kind: 'estuary',
    label: `${stem}.png`,
    href: image.src,
    controlRef: stem,
  }));
}

interface ImageBytes {
  readonly bytes: Uint8Array;
  readonly mime: string;
}

/** A page `blob:` URL read locally; null when it is not an image or cannot be read here. */
async function blobBytesOf(src: string): Promise<ImageBytes | null> {
  if (!src.startsWith(BLOB_SCHEME)) return null;
  try {
    const blob = await (await fetch(src)).blob();
    const mime = blob.type.toLowerCase();
    if (!(mime in EXTENSIONS)) return null;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime };
  } catch {
    return null;
  }
}

/** The image as PNG bytes; null when the page has not loaded it or the canvas may not read it. */
async function canvasBytesOf(image: HTMLImageElement): Promise<ImageBytes | null> {
  if (!image.complete || image.naturalWidth === 0 || image.naturalHeight === 0) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, PNG_MIME));
    return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), mime: PNG_MIME } : null;
  } catch {
    // A tainted canvas throws a SecurityError.
    return null;
  }
}

export async function runImageDownload(
  ctx: OpContext,
  params: FilesDownloadParams,
  writer: BlobWriter,
): Promise<FilesDownloadResult> {
  const { conversationId, assistantTurnKey, candidate } = params;
  if (settledConversationId() !== conversationId) {
    ctx.fail('unverified', 'The tab shows another conversation.', {
      expected: conversationId,
      actual: settledConversationId(),
    });
  }
  const found = findReplyByKey(assistantTurnKey);
  if (!found) ctx.fail('selector-missing', 'The reply is not on the page.');
  const shown = uniqueImages(generatedImagesOf(found.item)).find(
    ({ image }) => image.src === candidate.href,
  );
  if (!shown) {
    ctx.fail('not-found', 'The reply no longer shows this image.', { reason: 'image-missing' });
  }
  const read = (await blobBytesOf(shown.image.src)) ?? (await canvasBytesOf(shown.image));
  if (!read) {
    ctx.fail('unverified', 'The page did not hand over the image.', {
      reason: 'image-unreadable',
    });
  }
  if (read.bytes.length > MAX_ATTACHMENT_BYTES) {
    ctx.fail('attachment-too-large', `${candidate.label} is larger than the download limit.`, {
      size: read.bytes.length,
      limit: MAX_ATTACHMENT_BYTES,
    });
  }
  const meta = {
    name: `${shown.stem}.${EXTENSIONS[read.mime] ?? 'png'}`,
    size: read.bytes.length,
    sha256: await sha256OfBytes(read.bytes),
    mime: read.mime,
  };
  const blobId = await uploadBlob(ctx, read.bytes, meta, writer);
  return { ...meta, blobId };
}

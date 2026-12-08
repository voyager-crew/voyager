/**
 * Background media fetch + upload relay for `gv.bridge.media.fetch`.
 * Fetches remote HTTPS media (`image/*`, `video/*`, `audio/*`, or binary
 * assets) from Google CDN / signed storage URLs in the service worker (avoiding
 * page-origin CORS errors on redirects), caps at `MAX_ATTACHMENT_BYTES`, and
 * streams directly into `voyager serve` via `blobCreate` / `blobWrite` / `blobCommit`.
 */
import {
  GOOGLE_BRIDGE_MEDIA_ORIGINS,
  GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS,
} from '@/features/bridge/mediaOrigins';
import {
  type BridgeError,
  MAX_ATTACHMENT_BYTES,
  bridgeError,
  validateMessage,
} from '@/features/bridge/protocol';
import type { BridgeMediaFetchReply } from '@/features/bridge/runtimeMessages';
import { matchesAnyPattern } from '@/features/plugins/sites/matchPattern';

import type { BridgeClient, PairedConnection } from './bridgeClient';
import { BRIDGE_SITE_TABLE, resolveBridgeSite } from './bridgeSites';
import { senderIsHolder } from './bridgeTabs';
import type { BridgeTaskRecord, BridgeTaskStore } from './bridgeTaskStore';
import { captureStudioAudioDownloadUrl } from './studioAudioCapture';

const CHUNK_BYTES = 1024 * 1024;
const ENCODE_SLICE = 0x8000;
const FALLBACK_MIME = 'application/octet-stream';
// WebExtension host wildcards cover the apex, while the site's matcher only
// covers subdomains. Preserve the explicitly allowed CDN apexes as well.
const withApex = (pattern: string): string[] =>
  pattern.startsWith('https://*.')
    ? [pattern, pattern.replace('https://*.', 'https://')]
    : [pattern];
const MEDIA_PATTERNS = GOOGLE_BRIDGE_MEDIA_ORIGINS.flatMap(withApex);
const OPTIONAL_MEDIA_PATTERNS = GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS.map((origin) => ({
  origin,
  patterns: withApex(origin),
}));
const MEDIA_ACCESS_MESSAGE =
  "Allow video and audio downloads on the Local Bridge card in Voyager's popup, then try again.";

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
};

const EXT_MIMES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  pdf: 'application/pdf',
};

export interface MediaFetchMessageFields {
  readonly taskId: string;
  readonly docNonce: string;
  readonly url: unknown;
  readonly name?: unknown;
  readonly studioAudioCardIndex?: unknown;
}

export interface MediaFetchDeps {
  readonly store: Pick<BridgeTaskStore, 'getTask' | 'updateTask'>;
  readonly client: Pick<BridgeClient, 'blobCreate' | 'blobWrite' | 'blobCommit'>;
  readonly connection: () => Promise<PairedConnection | null>;
  readonly ready: () => Promise<void>;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  /** Whether the optional host access `origins` is granted; defaults to `chrome.permissions`. */
  readonly hasHostAccess?: (origins: readonly string[]) => Promise<boolean>;
}

export interface MediaFetchRelay {
  fetchAndUpload(
    sender: chrome.runtime.MessageSender,
    request: MediaFetchMessageFields,
  ): Promise<BridgeMediaFetchReply>;
}

const refuse = (error: BridgeError): BridgeMediaFetchReply => ({ ok: false, error });

function parseHttpsUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.port !== '' || parsed.username || parsed.password) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseAllowedMediaFetchUrl(rawUrl: unknown, senderPageUrl?: string): URL | null {
  const parsed = parseHttpsUrl(rawUrl);
  if (!parsed) return null;
  if (matchesAnyPattern(parsed.href, MEDIA_PATTERNS)) return parsed;
  const senderUrl = parseHttpsUrl(senderPageUrl);
  return senderUrl?.origin === parsed.origin ? parsed : null;
}

function normalizeMime(raw: string | null | undefined, url: URL): string {
  const base = raw?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  if (base && base !== FALLBACK_MIME) return base.slice(0, 255);
  const ext = url.pathname.split('.').pop()?.toLowerCase() ?? '';
  return EXT_MIMES[ext] ?? (base || FALLBACK_MIME);
}

function isAllowedMediaMime(mime: string): boolean {
  return (
    mime.startsWith('image/') ||
    mime.startsWith('video/') ||
    mime.startsWith('audio/') ||
    mime === FALLBACK_MIME ||
    mime === 'application/pdf'
  );
}

function filenameFromUrlOrHeader(url: URL, header: string | null, fallback: unknown): string {
  const dispMatch = /filename\*?=(?:UTF-8''|")?([^";\r\n"]+)/i.exec(header ?? '');
  if (dispMatch?.[1]) {
    try {
      return decodeURIComponent(dispMatch[1].trim());
    } catch {
      return dispMatch[1].trim();
    }
  }
  const seg = url.pathname.split('/').filter(Boolean).at(-1);
  if (seg && seg.length <= 180) {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  }
  return typeof fallback === 'string' ? fallback : '';
}

function sanitizeName(raw: string, mime: string): string {
  const cleaned =
    raw
      .replace(/[/\\\0]/g, '_')
      .replace(/^\.+/, '')
      .trim() || 'artifact';
  const trimmed = cleaned.slice(0, 240);
  if (/\.[a-z0-9]{1,8}$/i.test(trimmed)) return trimmed.slice(0, 255);
  const ext = MIME_EXTENSIONS[mime];
  return ext ? `${trimmed}.${ext}`.slice(0, 255) : trimmed.slice(0, 255);
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += ENCODE_SLICE) {
    binary += String.fromCharCode(...bytes.subarray(start, start + ENCODE_SLICE));
  }
  return btoa(binary);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function readBoundedBytes(
  response: Response,
): Promise<Uint8Array | 'too-large' | 'length-mismatch' | null> {
  const declared = Number(response.headers.get('Content-Length') || '0');
  if (Number.isFinite(declared) && declared > MAX_ATTACHMENT_BYTES) return 'too-large';
  const encoding = response.headers.get('Content-Encoding');
  // Content-Length describes the encoded representation when compression is used.
  const expected =
    Number.isSafeInteger(declared) &&
    declared > 0 &&
    (!encoding || encoding.toLowerCase() === 'identity')
      ? declared
      : null;

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > MAX_ATTACHMENT_BYTES) return 'too-large';
    if (expected !== null && expected !== buf.byteLength) return 'length-mismatch';
    return buf.byteLength ? buf : null;
  }

  const reader = response.body.getReader();
  const chunks: (Uint8Array | undefined)[] = [];
  let target: Uint8Array | null = null;
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      const offset = total;
      total += value.byteLength;
      if (total > MAX_ATTACHMENT_BYTES || (expected !== null && total > expected)) {
        await reader.cancel().catch(() => undefined);
        return total > MAX_ATTACHMENT_BYTES ? 'too-large' : 'length-mismatch';
      }
      if (expected !== null) {
        // A complete first chunk already owns the payload; otherwise copy directly into
        // one known-size buffer rather than retaining an entire second copy.
        target ??= total === expected ? value : new Uint8Array(expected);
        if (target !== value) target.set(value, offset);
      } else {
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  if (expected !== null && total !== expected) return 'length-mismatch';
  if (total === 0) return null;
  if (target) return target;
  if (chunks.length === 1) return chunks[0]!;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (let index = 0; index < chunks.length; index++) {
    const chunk = chunks[index]!;
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
    chunks[index] = undefined;
  }
  return bytes;
}

type FetchOutcome =
  | { readonly kind: 'response'; readonly response: Response }
  | { readonly kind: 'network-error' };

/**
 * Lets the browser follow redirects. A `manual` redirect reaches fetch as an
 * opaque response with no status and no Location in every browser, so its
 * hops cannot be checked one by one; the final URL is checked against the
 * same allowlist before a byte is read.
 */
async function fetchFollowingRedirects(
  fetchImpl: typeof fetch,
  url: URL,
  credentials: RequestCredentials,
  signal: AbortSignal,
): Promise<FetchOutcome> {
  try {
    return {
      kind: 'response',
      response: await fetchImpl(url.href, { credentials, redirect: 'follow', signal }),
    };
  } catch {
    return { kind: 'network-error' };
  }
}

/** The optional host access `url` needs, or none when Voyager always holds its host. */
function optionalMediaOrigin(url: URL): string | null {
  return (
    OPTIONAL_MEDIA_PATTERNS.find(({ patterns }) => matchesAnyPattern(url.href, patterns))?.origin ??
    null
  );
}

async function defaultHasHostAccess(origins: readonly string[]): Promise<boolean> {
  const contains = globalThis.chrome?.permissions?.contains;
  if (!contains) return true;
  try {
    return await contains({ origins: [...origins] });
  } catch {
    return true;
  }
}

export function createMediaFetchRelay(deps: MediaFetchDeps): MediaFetchRelay {
  const now = deps.now ?? (() => Date.now());
  const fetchImpl: typeof fetch = deps.fetch ?? ((...args) => fetch(...args));
  const hasHostAccess = deps.hasHostAccess ?? defaultHasHostAccess;

  const holderTask = async (
    sender: chrome.runtime.MessageSender,
    request: MediaFetchMessageFields,
  ): Promise<
    { record: BridgeTaskRecord; connection: PairedConnection } | BridgeMediaFetchReply
  > => {
    await deps.ready();
    const record = await deps.store.getTask(request.taskId);
    if (
      !record ||
      record.op !== 'files.download' ||
      record.state !== 'running' ||
      record.cancelling !== undefined ||
      !senderIsHolder(sender, request.docNonce, record, resolveBridgeSite(record.site))
    ) {
      return refuse(bridgeError('unauthorized', 'No running download holds this page.'));
    }
    const connection = await deps.connection();
    if (!connection || connection.serverId !== record.serverId) {
      return refuse(bridgeError('not-paired', 'The bridge is not paired.'));
    }
    return { record, connection };
  };

  return {
    async fetchAndUpload(sender, request) {
      const held = await holderTask(sender, request);
      if ('ok' in held) return held;
      const { record, connection } = held;
      if (record.download) {
        return refuse(bridgeError('bad-request', 'This task has already created its blob.'));
      }

      const senderPageUrl = sender.tab?.url ?? sender.url;
      let rawUrl = request.url;
      if (
        typeof request.studioAudioCardIndex === 'number' &&
        Number.isSafeInteger(request.studioAudioCardIndex) &&
        request.studioAudioCardIndex >= 0 &&
        BRIDGE_SITE_TABLE[resolveBridgeSite(record.site)].supportsStudioAudioMenuCapture &&
        sender.tab?.id !== undefined
      ) {
        const captured = await captureStudioAudioDownloadUrl(
          sender.tab.id,
          request.studioAudioCardIndex,
        );
        if (!captured) {
          return refuse(
            bridgeError(
              'unsupported-data',
              'The Studio audio card download URL could not be resolved.',
            ),
          );
        }
        rawUrl = captured;
      }
      const targetUrl = parseAllowedMediaFetchUrl(rawUrl, senderPageUrl);
      if (!targetUrl) {
        return refuse(bridgeError('unsupported-data', 'The media URL host is not allowed.'));
      }

      const needed = optionalMediaOrigin(targetUrl);
      if (needed && !(await hasHostAccess([needed]))) {
        return refuse(bridgeError('permission-missing', MEDIA_ACCESS_MESSAGE, { origin: needed }));
      }

      // A download that outlives its task stops reading instead of filling memory.
      const signal = AbortSignal.timeout(Math.max(1, record.deadline - now()));
      let outcome = await fetchFollowingRedirects(fetchImpl, targetUrl, 'include', signal);
      if (outcome.kind === 'network-error' || !outcome.response.ok) {
        outcome = await fetchFollowingRedirects(fetchImpl, targetUrl, 'omit', signal);
      }
      if (outcome.kind !== 'response' || !outcome.response.ok) {
        // A redirect onto a media host still waiting for its grant fails like a network error.
        if (!(await hasHostAccess(GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS))) {
          return refuse(bridgeError('permission-missing', MEDIA_ACCESS_MESSAGE));
        }
        const status = outcome.kind === 'response' ? outcome.response.status : 0;
        return refuse(
          bridgeError(
            'unsupported-data',
            status ? `Media fetch failed with HTTP ${status}.` : 'Media fetch failed.',
          ),
        );
      }

      const { response } = outcome;
      const finalUrl = response.url
        ? parseAllowedMediaFetchUrl(response.url, senderPageUrl)
        : targetUrl;
      if (!finalUrl) {
        return refuse(
          bridgeError('unsupported-data', 'The media redirect target host is not allowed.'),
        );
      }

      const mime = normalizeMime(response.headers.get('Content-Type'), finalUrl);
      if (!isAllowedMediaMime(mime)) {
        return refuse(bridgeError('unsupported-data', `Unsupported media content type: ${mime}.`));
      }

      let bytes: Awaited<ReturnType<typeof readBoundedBytes>>;
      try {
        bytes = await readBoundedBytes(response);
      } catch {
        return refuse(
          signal.aborted
            ? bridgeError('timeout', 'The media download ran past its deadline.')
            : bridgeError('unsupported-data', 'The media download was interrupted.'),
        );
      }
      if (bytes === 'too-large') {
        return refuse(
          bridgeError('attachment-too-large', 'The download is larger than the bridge carries.', {
            limit: MAX_ATTACHMENT_BYTES,
          }),
        );
      }
      if (bytes === 'length-mismatch') {
        return refuse(
          bridgeError('unsupported-data', 'Media response length did not match Content-Length.'),
        );
      }
      if (!bytes) {
        return refuse(bridgeError('unsupported-data', 'The downloaded media was empty.'));
      }

      const rawName = filenameFromUrlOrHeader(
        finalUrl,
        response.headers.get('Content-Disposition'),
        request.name,
      );
      const name = sanitizeName(rawName, mime);
      const size = bytes.byteLength;
      const sha256 = await sha256Hex(bytes);

      const body = validateMessage('blobCreateRequest', {
        jobId: record.jobId,
        taskId: record.taskId,
        name,
        size,
        sha256,
        mime,
      });
      if (!body.ok) {
        return refuse(
          bridgeError('bad-request', 'The download does not describe a valid file.', {
            issues: body.issues.slice(0, 5),
          }),
        );
      }

      // The task may have been stopped while the bytes were read: create no blob for it.
      const live = await deps.store.getTask(record.taskId);
      if (!live || live.state !== 'running' || live.cancelling !== undefined || live.download) {
        return refuse(bridgeError('cancelled', 'The download task ended meanwhile.'));
      }

      const created = await deps.client.blobCreate(connection, body.value);
      if (!created.ok) return refuse(created.error);
      const { blobId } = created.data;

      const kept = await deps.store.updateTask(
        record.taskId,
        { download: { blobId, size }, lastProgressAt: now() },
        (current) => current.download === undefined && current.cancelling === undefined,
      );
      if (!kept) return refuse(bridgeError('cancelled', 'The download task ended meanwhile.'));

      for (let offset = 0; offset < size; offset += CHUNK_BYTES) {
        const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
        const written = await deps.client.blobWrite(connection, {
          blobId,
          offset,
          base64: encodeBase64(chunk),
        });
        if (!written.ok) return refuse(written.error);
        await deps.store.updateTask(record.taskId, { lastProgressAt: now() });
      }

      const committed = await deps.client.blobCommit(connection, blobId);
      if (!committed.ok) return refuse(committed.error);
      const stored = committed.data;
      if (stored.blobId !== blobId || stored.size !== size || stored.sha256 !== sha256) {
        return refuse(
          bridgeError('hash-mismatch', 'voyager serve committed another blob than was written.'),
        );
      }
      await deps.store.updateTask(record.taskId, { lastProgressAt: now() });
      return { ok: true, file: { name, size, sha256, mime, blobId } };
    },
  };
}

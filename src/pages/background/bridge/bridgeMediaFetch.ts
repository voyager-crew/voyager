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
import {
  type BridgeMediaFetchReply,
  STUDIO_CAPTURE_NONCE_RE,
} from '@/features/bridge/runtimeMessages';
import { matchesAnyPattern } from '@/features/plugins/sites/matchPattern';

import type { BridgeClient, PairedConnection } from './bridgeClient';
import { BRIDGE_SITE_TABLE, resolveBridgeSite } from './bridgeSites';
import { senderIsHolder } from './bridgeTabs';
import type { BridgeTaskRecord, BridgeTaskStore } from './bridgeTaskStore';
import {
  filenameFromUrlOrHeader,
  isAllowedMediaMime,
  normalizeMime,
  sanitizeName,
} from './mediaFileTypes';
import { captureStudioDownloadUrl } from './studioAudioCapture';

const CHUNK_BYTES = 1024 * 1024;
const ENCODE_SLICE = 0x8000;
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
/** How long the Studio Download item may take to open its address. */
const STUDIO_CAPTURE_MS = 3_000;

export interface MediaFetchMessageFields {
  readonly taskId: string;
  readonly docNonce: string;
  readonly url: unknown;
  readonly name?: unknown;
  readonly studioCaptureNonce?: unknown;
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
  /** Clicks the marked Studio Download item; defaults to {@link captureStudioDownloadUrl}. */
  readonly captureStudio?: typeof captureStudioDownloadUrl;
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
  const captureStudio = deps.captureStudio ?? captureStudioDownloadUrl;

  /** The task is still the running download it was, with nothing stopping it. */
  const stillRunning = async (record: BridgeTaskRecord): Promise<boolean> => {
    const live = await deps.store.getTask(record.taskId);
    return (
      live !== null &&
      live !== undefined &&
      live.state === 'running' &&
      live.cancelling === undefined &&
      !live.download
    );
  };

  /** Resolves the Studio audio address the marked Download item opens, or a refusal. */
  const studioAddress = async (
    sender: chrome.runtime.MessageSender,
    record: BridgeTaskRecord,
    nonce: unknown,
    signal: AbortSignal,
  ): Promise<{ url: string } | BridgeMediaFetchReply> => {
    const tabId = sender.tab?.id;
    if (
      typeof nonce !== 'string' ||
      !STUDIO_CAPTURE_NONCE_RE.test(nonce) ||
      !BRIDGE_SITE_TABLE[resolveBridgeSite(record.site)].supportsStudioAudioMenuCapture ||
      tabId === undefined
    ) {
      return refuse(bridgeError('bad-request', 'This page cannot download a Studio audio card.'));
    }
    const left = Math.min(STUDIO_CAPTURE_MS, record.deadline - now());
    if (left <= 0 || signal.aborted) {
      return refuse(bridgeError('timeout', 'The media download ran past its deadline.'));
    }
    const expired = new Promise<'expired'>((resolve) => {
      signal.addEventListener('abort', () => resolve('expired'), { once: true });
    });
    const captured = await Promise.race([captureStudio(tabId, nonce, left), expired]);
    if (captured === 'expired') {
      return refuse(bridgeError('timeout', 'The media download ran past its deadline.'));
    }
    // The click is the only page event; a stop during it must not start a fetch.
    if (!(await stillRunning(record))) {
      return refuse(bridgeError('cancelled', 'The download task ended meanwhile.'));
    }
    if (captured.kind === 'unavailable') {
      return refuse(
        bridgeError('unsupported-data', 'Voyager could not reach the NotebookLM page to download.'),
      );
    }
    if (captured.kind === 'not-opened') {
      return refuse(
        bridgeError(
          'unsupported-data',
          "The Studio audio card's Download item did not open a NotebookLM audio address.",
        ),
      );
    }
    return { url: captured.url };
  };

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
      // A download that outlives its task stops reading instead of filling memory.
      const signal = AbortSignal.timeout(Math.max(1, record.deadline - now()));
      let rawUrl = request.url;
      if (request.studioCaptureNonce !== undefined) {
        const studio = await studioAddress(sender, record, request.studioCaptureNonce, signal);
        if ('ok' in studio) return studio;
        rawUrl = studio.url;
      }
      const targetUrl = parseAllowedMediaFetchUrl(rawUrl, senderPageUrl);
      if (!targetUrl) {
        return refuse(bridgeError('unsupported-data', 'The media URL host is not allowed.'));
      }

      const needed = optionalMediaOrigin(targetUrl);
      if (needed && !(await hasHostAccess([needed]))) {
        return refuse(bridgeError('permission-missing', MEDIA_ACCESS_MESSAGE, { origin: needed }));
      }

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
      // A redirect may land on a media host the person has not allowed yet, even
      // when the browser hands back a readable response from it.
      const finalNeeded = optionalMediaOrigin(finalUrl);
      if (finalNeeded && !(await hasHostAccess([finalNeeded]))) {
        return refuse(
          bridgeError('permission-missing', MEDIA_ACCESS_MESSAGE, { origin: finalNeeded }),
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

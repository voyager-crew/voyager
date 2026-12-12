import { historySessionRetired } from '@/core/gemini/historyReadiness';
import { extractRouteUserIdFromPath } from '@/core/services/AccountIsolationService';
import { decodeBatchExecute } from '@/core/utils/batchexecute';
import { isRecord } from '@/core/utils/record';

import {
  getLegacyTurnIndex,
  isServerTurnId,
  makeServerTurnId,
  makeStableTurnId,
} from '../fork/turnId';
import { HistoryTurnIds } from './historyTurnIds';
import { timestampAccount } from './messageTimestampIdentity';

/**
 * History timestamps — real server-side message times for the timeline.
 *
 * Gemini's conversation-load RPC (`hNvQHb` batchexecute) carries a
 * `[seconds, nanos]` server timestamp for every turn. The MAIN-world
 * `public/conversation-history-observer.js` captures those responses and
 * bridges them here via window.postMessage; this module parses them and the
 * TimelineManager matches the parsed turns to its markers so tooltips and
 * inline timestamps show when a message was actually sent — even for
 * conversations that happened on another device.
 *
 * Parsing is structural and defensive: Gemini's payload shape can change
 * without notice, so every access narrows `unknown` and any mismatch yields
 * an empty result (the feature silently falls back to first-seen recording).
 *
 * Observed turn shape (2026-07, see hNvQHb capture):
 * ```
 * [ [cid, rid],                         // ids; cid like "c_26dfc929fd75fe3d"
 *   [cid, rid, rcid],
 *   [[userText, ...], 2, null, 1, ...], // user query
 *   [[[rcid, [modelText], ...]]],       // model response candidates
 *   ...,
 *   [seconds, nanos] ]                  // ★ turn timestamp (a direct child)
 * ```
 */

// Bridge to the MAIN-world conversation-history-observer (document_start).
// Must match the `source` strings in public/conversation-history-observer.js.
export const OBS_SRC = 'gv-history-observer';
const OBS_CMD = 'gv-history-observer-cmd';

// Epoch-seconds sanity window for a turn timestamp: 2015..2096.
const MIN_EPOCH_SEC = 1_420_000_000;
const MAX_EPOCH_SEC = 4_000_000_000;
const MAX_NANOS = 1_000_000_000;

export interface HistoryTurnTimestamp {
  /** Stable response identity from Gemini's `[cid, rid]` tuple. */
  turnId: string;
  /** User query text as the server stored it (whitespace-collapsed). */
  userText: string;
  /** Turn creation time in ms since epoch. */
  timestampMs: number;
}

export interface HistoryTurnIdentity {
  /** Stable response identity from Gemini's `[cid, rid]` tuple. */
  turnId: string;
  /** User text is optional for identity; malformed text must not shift later indexes. */
  userText: string | null;
  /** Timestamp is optional for identity; malformed time must not shift later indexes. */
  timestampMs: number | null;
}

/** Collapse whitespace so DOM-derived and API-derived text compare equal. */
export function normalizeTurnText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isConversationCid(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('c_');
}

/** A turn's timestamp is a `[seconds, nanos]` pair among its direct children. */
function findTurnTimestampMs(turn: unknown[]): number | null {
  for (let i = turn.length - 1; i >= 0; i--) {
    const child = turn[i];
    if (!Array.isArray(child) || child.length < 2) continue;
    const [sec, nanos] = child;
    if (typeof sec !== 'number' || !Number.isInteger(sec)) continue;
    if (typeof nanos !== 'number' || nanos < 0 || nanos >= MAX_NANOS) continue;
    if (sec < MIN_EPOCH_SEC || sec > MAX_EPOCH_SEC) continue;
    return sec * 1000 + Math.round(nanos / 1_000_000);
  }
  return null;
}

/** User text sits at turn[2][0][0]. */
function findTurnUserText(turn: unknown[]): string | null {
  const query = turn[2];
  if (!Array.isArray(query)) return null;
  const textWrap = query[0];
  if (!Array.isArray(textWrap)) return null;
  const text = textWrap[0];
  return typeof text === 'string' && text.trim() ? normalizeTurnText(text) : null;
}

function readTurn(value: unknown): { cid: string; turn: HistoryTurnIdentity } | null {
  if (!Array.isArray(value)) return null;
  const idTuple = value[0];
  if (!Array.isArray(idTuple) || !isConversationCid(idTuple[0])) return null;
  const turnId = typeof idTuple[1] === 'string' ? makeServerTurnId(idTuple[1]) : null;
  if (!turnId) return null;

  return {
    cid: idTuple[0],
    turn: {
      turnId,
      userText: findTurnUserText(value),
      timestampMs: findTurnTimestampMs(value),
    },
  };
}

/**
 * Extract the complete ordered turn list used for reliable legacy aliases.
 * Entries remain in place even when optional text/timestamp fields are absent.
 */
export function extractHistoryTurnIdentities(payload: unknown): Map<string, HistoryTurnIdentity[]> {
  const byCid = new Map<string, HistoryTurnIdentity[]>();
  if (!Array.isArray(payload)) return byCid;

  for (const candidate of payload) {
    if (!Array.isArray(candidate)) continue;
    for (const item of candidate) {
      const read = readTurn(item);
      if (!read) continue;
      const existing = byCid.get(read.cid);
      if (existing) existing.push(read.turn);
      else byCid.set(read.cid, [read.turn]);
    }
    if (byCid.size) break;
  }
  return byCid;
}

function hasTimestamp(turn: HistoryTurnIdentity): turn is HistoryTurnTimestamp {
  return turn.userText !== null && turn.timestampMs !== null;
}

/**
 * Extract per-conversation turn timestamps from one decoded hNvQHb payload.
 * Each timestamp stays attached to the same server response id used by the DOM.
 */
export function extractHistoryTurns(payload: unknown): Map<string, HistoryTurnTimestamp[]> {
  const byCid = new Map<string, HistoryTurnTimestamp[]>();
  extractHistoryTurnIdentities(payload).forEach((turns, cid) => {
    const complete = turns.filter(hasTimestamp);
    if (complete.length > 0) byCid.set(cid, complete);
  });
  return byCid;
}

// Older observers provide only the RPC URL. A missing slot is not evidence of slot 0.
function isCurrentCapture(
  payload: Record<string, unknown>,
  slot: string | null,
  retiredSlots: ReadonlyMap<string | null, number>,
): boolean {
  // A bare legacy capture is ambiguous after the page has shown another account.
  const since = retiredSlots.get(slot);
  if (since !== undefined && !('startedAt' in payload)) return false;
  const needsSlot = retiredSlots.size > 0 && !('slot' in payload);
  if ('slot' in payload && payload.slot !== slot) return false;
  if (
    'startedAt' in payload &&
    (typeof payload.startedAt !== 'number' ||
      !Number.isFinite(payload.startedAt) ||
      payload.startedAt < (since ?? 0))
  )
    return false;
  if (!('url' in payload)) return !needsSlot;
  if (typeof payload.url !== 'string') return false;
  try {
    const url = new URL(payload.url, location.href);
    if (url.origin !== location.origin) return false;
    const requested = extractRouteUserIdFromPath(url.pathname);
    if (requested !== null && requested !== slot) return false;
    const authuser = url.searchParams.get('authuser');
    if (authuser && /^\d+$/.test(authuser)) {
      if (slot !== null) return authuser === slot;
      if (authuser !== '0') return false;
    }
    return !needsSlot || requested !== null;
  } catch {
    return false;
  }
}

type HistoryTimestampSubscriber = (cids: string[]) => void;

const MAX_CACHED_CONVERSATIONS = 16;
const MAX_PROCESSED_CAPTURE_IDS = 64;

/**
 * Receives observer captures and keeps parsed turns per conversation cid.
 * Later captures for the same conversation (pagination, revisits) merge in;
 * the server response id identifies repeated turns.
 */
export class HistoryTimestampStore {
  private byCid = new Map<string, Map<string, HistoryTurnTimestamp>>();
  private aliases = new HistoryTurnIds(null);
  private cidRevisions = new Map<string, number>();
  private revisionCounter = 0;
  private processedCaptureIds = new Set<string>();
  private subscribers = new Set<HistoryTimestampSubscriber>();
  private handler: ((ev: MessageEvent) => void) | null = null;
  private readonly accountListeners = new Set<(firstProof: boolean) => void>();
  private awaitingProof = false;
  private account: ReturnType<typeof timestampAccount> = {
    slot: null,
    verified: false,
    suffix: '',
  };
  // On a return to a slot, pending requests from its previous owner stay retired.
  private readonly retiredSlots = new Map<string | null, number>();

  /**
   * Start the page-lifetime bridge and hydrate the durable identity cache.
   * Identity capture is always enabled; the timestamp setting only controls UI.
   * Only the page service (`historyTimestampPageService`) calls this.
   */
  start(_legacyTimestampSetting?: boolean): Promise<void> {
    if (this.handler) return this.refreshAccount();

    this.account = timestampAccount();
    this.awaitingProof = !this.account.verified;
    this.handler = (ev: MessageEvent) => {
      if (ev.source !== window || ev.origin !== window.location.origin) return;
      const data: unknown = ev.data;
      if (!isRecord(data) || data.source !== OBS_SRC || data.type !== 'capture') return;
      this.consumeCapture(data.payload);
    };
    window.addEventListener('message', this.handler);
    this.postCommand('configure', { enabled: true });
    this.openAliases();
    return this.ready;
  }

  /** @deprecated Identity capture no longer follows the timestamp UI toggle. */
  setEnabled(_enabled: boolean): void {}

  /** Subscribe a TimelineManager; destroying one manager only removes its callback. */
  subscribe(subscriber: HistoryTimestampSubscriber): () => void {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  }

  /**
   * Stop the page-lifetime bridge (page unload and isolated unit tests only).
   * The MAIN-world observer stays configured: it is shared with the content
   * script that replaces this one, so switching it off here would blind that one.
   */
  stop(): void {
    if (this.handler) {
      window.removeEventListener('message', this.handler);
      this.handler = null;
    }
    this.resetTurns();
    this.aliases.close();
    this.aliases = new HistoryTurnIds(null);
    this.retiredSlots.clear();
    this.processedCaptureIds.clear();
    this.subscribers.clear();
  }

  onAccountChange(listener: (firstProof: boolean) => void): () => void {
    this.accountListeners.add(listener);
    return () => this.accountListeners.delete(listener);
  }

  /** Keep consumers subscribed, but retire pending reads and aliases from the old account. */
  refreshAccount(): Promise<void> {
    if (!this.handler) return Promise.resolve();
    const account = timestampAccount();
    const previous = this.account;
    if (account.suffix === previous.suffix && account.slot === previous.slot) return this.ready;

    // A return to a slot starts a new visit. Losing proof without leaving
    // the slot is an ambiguous gap, not the beginning of another visit.
    const changedSlot = account.slot !== previous.slot;
    const firstProof = !changedSlot && this.awaitingProof && account.verified;
    this.awaitingProof = changedSlot && !account.verified;
    if (!firstProof) {
      this.retiredSlots.set(previous.slot, performance.now());
      this.resetTurns();
    }
    this.account = account;
    this.openAliases(firstProof);
    for (const listener of this.accountListeners) listener(firstProof);
    return this.ready;
  }

  private resetTurns(): void {
    this.byCid.clear();
    this.cidRevisions.clear();
  }

  /** Aliases and times share one decision, including when the UI remounts mid-gap. */
  get storageAccount() {
    const account = this.handler ? this.account : timestampAccount();
    return { ...account, canReadStored: account.verified || !this.retiredSlots.has(account.slot) };
  }

  private openAliases(firstProof = false): void {
    const previous = this.aliases;
    previous.close();
    const account = this.storageAccount;
    const aliases = new HistoryTurnIds(
      account.canReadStored ? account : null,
      firstProof ? previous : undefined,
    );
    this.aliases = aliases;
    void aliases.ready.then(() => {
      if (this.aliases === aliases) this.postCommand('flush');
    });
  }

  get ready(): Promise<void> {
    return this.aliases.ready;
  }

  /** Backward-compatible test/helper alias. TimelineManager must not call this on SPA switches. */
  dispose(): void {
    this.stop();
  }

  /**
   * Turns for a conversation, by the native id from the URL
   * (e.g. `26dfc929fd75fe3d` for cid `c_26dfc929fd75fe3d`).
   */
  getTurns(nativeConversationId: string): HistoryTurnTimestamp[] | null {
    const cid = `c_${nativeConversationId}`;
    const turns = this.byCid.get(cid);
    if (!turns || turns.size === 0) return null;
    // Map insertion order doubles as a compact LRU for parsed conversations.
    this.byCid.delete(cid);
    this.byCid.set(cid, turns);
    return Array.from(turns.values());
  }

  /** Latest real server-side turn time available for one conversation. */
  getLatestTurnTimestamp(nativeConversationId: string): number | null {
    const turns = this.getTurns(nativeConversationId);
    if (!turns) return null;

    let latest = -Infinity;
    turns.forEach(({ timestampMs }) => {
      if (timestampMs > latest) latest = timestampMs;
    });
    return Number.isFinite(latest) ? latest : null;
  }

  /** Monotonic version of the parsed inputs for one native conversation. */
  getRevision(nativeConversationId: string): number {
    return this.cidRevisions.get(`c_${nativeConversationId}`) ?? 0;
  }

  /** Whether a complete ordered hNvQHb identity list is available. */
  hasTurnIdentityMap(nativeConversationId: string): boolean {
    return (this.aliases.get(`c_${nativeConversationId}`)?.length ?? 0) > 0;
  }

  /** Resolve either an old positional id or a server id to the canonical server id. */
  resolveCanonicalTurnId(nativeConversationId: string, turnId: string): string | null {
    const trimmed = turnId.trim();
    if (!trimmed) return null;
    if (isServerTurnId(trimmed)) return trimmed.toLowerCase();

    const legacyIndex = getLegacyTurnIndex(trimmed);
    if (legacyIndex === null) return trimmed;
    return this.aliases.get(`c_${nativeConversationId}`)?.[legacyIndex] ?? null;
  }

  /** Reliable positional alias for a server id, never derived from mounted DOM order. */
  getLegacyTurnId(nativeConversationId: string, serverTurnId: string): string | null {
    if (!isServerTurnId(serverTurnId)) return null;
    const turnIds = this.aliases.get(`c_${nativeConversationId}`);
    if (!turnIds) return null;
    const index = turnIds.indexOf(serverTurnId.toLowerCase());
    return index < 0 ? null : makeStableTurnId(index);
  }

  /** Canonical id first, followed by a verified legacy alias when one exists. */
  getTurnIdAliases(nativeConversationId: string, turnId: string): string[] {
    const canonical = this.resolveCanonicalTurnId(nativeConversationId, turnId);
    if (!canonical) return [];
    const aliases = [canonical];
    const legacy = this.getLegacyTurnId(nativeConversationId, canonical);
    if (legacy && legacy !== canonical) aliases.push(legacy);
    return aliases;
  }

  private postCommand(type: 'configure' | 'flush' | 'ack', payload?: unknown): void {
    try {
      window.postMessage({ source: OBS_CMD, type, payload }, window.location.origin);
    } catch {
      // Observer absent (injection blocked or extension context invalidated).
    }
  }

  private rememberCapture(id: string): boolean {
    if (this.processedCaptureIds.has(id)) return false;
    this.processedCaptureIds.add(id);
    while (this.processedCaptureIds.size > MAX_PROCESSED_CAPTURE_IDS) {
      const oldest = this.processedCaptureIds.values().next().value;
      if (!oldest) break;
      this.processedCaptureIds.delete(oldest);
    }
    return true;
  }

  private touchConversation(cid: string): Map<string, HistoryTurnTimestamp> {
    const existing = this.byCid.get(cid) ?? new Map<string, HistoryTurnTimestamp>();
    this.byCid.delete(cid);
    this.byCid.set(cid, existing);
    while (this.byCid.size > MAX_CACHED_CONVERSATIONS) {
      const oldest = this.byCid.keys().next().value;
      if (!oldest) break;
      this.byCid.delete(oldest);
      this.cidRevisions.delete(oldest);
    }
    return existing;
  }

  private notifySubscribers(cids: string[]): void {
    if (cids.length === 0) return;
    this.subscribers.forEach((subscriber) => {
      try {
        subscriber(cids);
      } catch {
        // One stale UI subscriber must not block the shared store.
      }
    });
  }

  private consumeCapture(payload: unknown): void {
    if (!isRecord(payload)) return;
    const { id, body } = payload;
    if (typeof id !== 'string' || !id) return;

    try {
      // Remember rejected captures too so a replay after a switch cannot revive them.
      if (!this.rememberCapture(id) || typeof body !== 'string' || !body) return;
      void this.refreshAccount();
      if (isCurrentCapture(payload, this.account.slot, this.retiredSlots)) this.ingest(body);
    } finally {
      // ACK malformed and disabled captures too; otherwise they replay forever.
      this.postCommand('ack', { id });
    }
  }

  private ingest(body: string): void {
    const updatedCids = new Set<string>();
    decodeBatchExecute(body).forEach(({ payload: rpcPayload }) => {
      extractHistoryTurnIdentities(rpcPayload).forEach((identityTurns, cid) => {
        const turnIds = identityTurns.map((turn) => turn.turnId);
        if (turnIds.length === 0 || new Set(turnIds).size !== turnIds.length) return;

        if (this.aliases.capture(cid, turnIds)) updatedCids.add(cid);
        const existing = this.touchConversation(cid);
        let changed = false;
        for (const turn of identityTurns) {
          if (!hasTimestamp(turn) || existing.has(turn.turnId)) continue;
          existing.set(turn.turnId, turn);
          changed = true;
        }
        if (changed) {
          this.cidRevisions.set(cid, ++this.revisionCounter);
          updatedCids.add(cid);
        }
      });
    });

    this.notifySubscribers(Array.from(updatedCids));
  }
}

/** One parsed-data store per document; TimelineManager instances only subscribe to it. */
export const historyTimestampStore = new HistoryTimestampStore();

/** A retired page cannot receive fresh history updates. */
export function subscribeHistoryTimestamps(subscriber: HistoryTimestampSubscriber): () => void {
  return historySessionRetired() ? () => {} : historyTimestampStore.subscribe(subscriber);
}

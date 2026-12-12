import { type IStorageService, StorageKeyNotFoundError } from '@/core/services/StorageService';
import { StorageKeys, type TurnId } from '@/core/types/common';

export type TimestampEdit =
  | {
      kind: 'record';
      conversationId: string;
      turnId: TurnId;
      timestamp: number;
      source: 'history' | 'first-seen';
    }
  | { kind: 'clear'; conversationId: string }
  | { kind: 'adopt'; source: string; target: string; turnIds: readonly TurnId[] }
  | { kind: 'retire-legacy' };

export type ConversationTimes = Map<string, Map<TurnId, number>>;
const KEY = StorageKeys.GV_MESSAGE_TIMESTAMPS;
export function isTimestampTurnId(input: unknown): input is TurnId {
  return typeof input === 'string' && input.length > 0;
}

interface TimestampMap {
  [turnId: string]: number;
}

interface TimestampStorageData {
  version: 2;
  conversations: Record<string, TimestampMap>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isTimestampMap(value: unknown): value is TimestampMap {
  if (!isRecord(value)) return false;
  return Object.values(value).every(isFiniteTimestamp);
}

/** Cap on stored conversations; oldest (by latest timestamp) are pruned first. */
export const MAX_TIMESTAMP_CONVERSATIONS = 300;

/**
 * Pure helper: pick which conversation ids to drop so at most
 * `maxConversations` remain. Conversations whose latest timestamp is oldest
 * are dropped first; empty conversations count as oldest.
 */
export function selectConversationIdsToPrune<K>(
  conversations: ReadonlyMap<string, ReadonlyMap<K, number>>,
  maxConversations: number,
): string[] {
  if (maxConversations < 0 || conversations.size <= maxConversations) return [];

  const latestByConversation: Array<[string, number]> = [];
  conversations.forEach((turnTimestamps, conversationId) => {
    let latest = -Infinity;
    turnTimestamps.forEach((timestamp) => {
      if (timestamp > latest) latest = timestamp;
    });
    latestByConversation.push([conversationId, latest]);
  });

  latestByConversation.sort((a, b) => a[1] - b[1]);
  return latestByConversation
    .slice(0, conversations.size - maxConversations)
    .map(([conversationId]) => conversationId);
}

/** Keep v2 on disk. A storage read error or unknown version is not an empty store. */
export async function readTimestampStore(storage: IStorageService) {
  const result = await storage.get<unknown>(KEY);
  const times: ConversationTimes = new Map();
  if (!result.success) {
    if (result.error instanceof StorageKeyNotFoundError) return { times, legacy: false };
    throw result.error;
  }
  const data = result.data;
  if (data === undefined) return { times, legacy: false };
  if (isTimestampMap(data) && !('version' in data) && !('conversations' in data)) {
    return { times, legacy: true };
  }
  if (!isRecord(data) || data.version !== 2 || !isRecord(data.conversations)) {
    throw new Error('Unsupported message timestamp store');
  }
  for (const [cid, entries] of Object.entries(data.conversations)) {
    if (!isTimestampMap(entries)) throw new Error('Invalid message timestamps');
    const turns = new Map<TurnId, number>();
    for (const [id, timestamp] of Object.entries(entries)) {
      if (!isTimestampTurnId(id)) throw new Error('Invalid timestamp key');
      turns.set(id, timestamp);
    }
    times.set(cid, turns);
  }
  return { times, legacy: false };
}

export function applyTimestampEdit(times: ConversationTimes, edit: TimestampEdit): boolean {
  switch (edit.kind) {
    case 'record': {
      const entries = times.get(edit.conversationId) ?? new Map<TurnId, number>();
      const current = entries.get(edit.turnId);
      if (current === edit.timestamp || (current !== undefined && edit.source === 'first-seen'))
        return false;
      entries.set(edit.turnId, edit.timestamp);
      times.set(edit.conversationId, entries);
      return true;
    }
    case 'clear':
      return times.delete(edit.conversationId);
    case 'adopt': {
      const from = times.get(edit.source);
      if (!from || edit.source === edit.target) return false;
      const to = times.get(edit.target) ?? new Map<TurnId, number>();
      const size = from.size;
      for (const id of edit.turnIds) {
        const timestamp = from.get(id);
        if (timestamp === undefined || to.has(id)) continue;
        to.set(id, timestamp);
        from.delete(id);
      }
      if (from.size === size) return false;
      times.set(edit.target, to);
      if (!from.size) times.delete(edit.source);
      return true;
    }
    case 'retire-legacy':
      return false;
    default: {
      const _exhaustive: never = edit;
      return _exhaustive;
    }
  }
}

export function pruneTimestamps(times: ConversationTimes): void {
  // The v2 bucket can also contain pre-migration records from other platforms.
  const accounts = new Map<string, ConversationTimes>();
  for (const [cid, entries] of times) {
    if (!cid.startsWith('gemini:')) continue;
    const owner = cid.split(':acct:')[1] ?? '';
    const owned = accounts.get(owner) ?? new Map();
    owned.set(cid, entries);
    accounts.set(owner, owned);
  }
  for (const owned of accounts.values()) {
    for (const cid of selectConversationIdsToPrune(owned, MAX_TIMESTAMP_CONVERSATIONS))
      times.delete(cid);
  }
}

async function commit(storage: IStorageService, edits: readonly TimestampEdit[]): Promise<void> {
  const { times, legacy } = await readTimestampStore(storage);
  let changed = false;
  for (const edit of edits) if (applyTimestampEdit(times, edit)) changed = true;
  if (!changed) {
    if (legacy && edits.some((edit) => edit.kind === 'retire-legacy')) {
      const removed = await storage.remove(KEY);
      if (!removed.success) throw removed.error;
    }
    return;
  }
  pruneTimestamps(times);
  const conversations = Object.fromEntries(
    Array.from(times, ([id, turns]) => [id, Object.fromEntries(turns)]),
  );
  const saved = await storage.set(KEY, {
    version: 2,
    conversations,
  } satisfies TimestampStorageData);
  if (!saved.success) throw saved.error;
}

// All browser tabs submit to the same background owner. Each operation reads
// the latest snapshot after the previous write, including clears and draft moves.
const queues = new WeakMap<IStorageService, Promise<void>>();
export function writeTimestampEdits(
  storage: IStorageService,
  edits: readonly TimestampEdit[],
): Promise<void> {
  const pending = queues.get(storage) ?? Promise.resolve();
  const run = pending.then(() => commit(storage, edits));
  queues.set(
    storage,
    run.catch(() => {}),
  );
  return run;
}

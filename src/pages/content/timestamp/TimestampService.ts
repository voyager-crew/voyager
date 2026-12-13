import { sendTimestampEdits } from '@/core/gemini/timestampMessages';
import {
  MAX_TIMESTAMP_CONVERSATIONS,
  type ConversationTimes,
  type TimestampEdit,
  applyTimestampEdit,
  pruneTimestamps,
  readTimestampStore,
  writeTimestampEdits,
} from '@/core/gemini/timestampStore';
import { type IStorageService, StorageFactory } from '@/core/services/StorageService';
import type { TurnId } from '@/core/types/common';

export {
  MAX_TIMESTAMP_CONVERSATIONS,
  selectConversationIdsToPrune,
} from '@/core/gemini/timestampStore';

/** Immediate reads for labels, with a background owner for cross-tab v2 writes. */
export class TimestampService {
  private timestamps: ConversationTimes = new Map();
  private provisional: ConversationTimes | null = null;
  private canReadStored = true;
  private readonly storageService: IStorageService;
  private readonly write: (edits: readonly TimestampEdit[]) => Promise<void>;
  private readonly failedConversations = new Set<string>();
  private staged: TimestampEdit[] = [];
  private pending: Promise<void> | null = null;

  constructor(storage?: IStorageService) {
    this.storageService = storage ?? StorageFactory.create('local');
    this.write = storage ? (edits) => writeTimestampEdits(storage, edits) : sendTimestampEdits;
  }

  async initialize(): Promise<void> {
    const { times, legacy } = await readTimestampStore(this.storageService);
    this.timestamps = times;
    if (legacy) await this.write([{ kind: 'retire-legacy' }]);
  }

  /** Keep writes from an unconfirmed visit out of the shared v2 bucket.
   * On first proof only this page's live observations follow the owner.
   * Stored fallback records never enter this map. */
  setPageAccount(
    account: { verified: boolean; suffix: string; canReadStored?: boolean },
    firstProof = false,
  ): void {
    const live = this.provisional;
    // A fresh page may read old v2 times. After losing account proof, only
    // observations made in the current gap are available until proof returns.
    this.canReadStored = account.canReadStored ?? account.verified;
    this.provisional = account.verified ? null : new Map();
    if (!live || !firstProof || !account.verified) return;
    for (const [key, turns] of live) {
      const conversationId = key.split(':acct:')[0] + account.suffix;
      for (const [turnId, timestamp] of turns) {
        // Never replace an existing verified time with a provisional one.
        void this.stage({
          kind: 'record',
          conversationId,
          turnId,
          timestamp,
          source: 'first-seen',
        }).catch(() => {});
      }
    }
  }

  writeFailed(conversationId: string): boolean {
    return this.failedConversations.has(conversationId);
  }

  async whenPersisted(): Promise<void> {
    while (this.pending) await this.pending;
  }

  recordTimestamp(
    conversationId: string,
    turnId: TurnId,
    timestamp?: number,
    source: 'first-seen' | 'history' = timestamp === undefined ? 'first-seen' : 'history',
  ): Promise<void> {
    return this.stage({
      kind: 'record',
      conversationId,
      turnId,
      timestamp: timestamp ?? Date.now(),
      source,
    });
  }

  getTimestamp(conversationId: string, turnId: TurnId): number | null {
    const live = this.provisional?.get(conversationId)?.get(turnId);
    if (live !== undefined || !this.canReadStored) return live ?? null;
    return this.timestamps.get(conversationId)?.get(turnId) ?? null;
  }

  async formatTimestamp(conversationId: string, turnId: TurnId): Promise<string> {
    const timestamp = this.getTimestamp(conversationId, turnId);
    if (timestamp == null) return '';
    return this.formatAbsoluteTime(timestamp);
  }

  formatAbsoluteTime(timestamp: number): string {
    const date = new Date(timestamp);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
  }

  private stage(edit: TimestampEdit): Promise<void> {
    if (this.provisional) {
      applyTimestampEdit(this.provisional, edit);
      if (this.provisional.size > MAX_TIMESTAMP_CONVERSATIONS) pruneTimestamps(this.provisional);
      return Promise.resolve();
    }
    if (!applyTimestampEdit(this.timestamps, edit)) return this.pending ?? Promise.resolve();
    this.staged.push(edit);
    if (this.pending && this.staged.length > 1) return this.pending;
    const previous = this.pending;
    const done = new Promise<void>((resolve) => setTimeout(resolve, 0)).then(async () => {
      // Calls arriving during an in-flight write belong to the next promise.
      if (previous) await previous.catch(() => {});
      const edits = this.staged;
      this.staged = [];
      pruneTimestamps(this.timestamps);
      const affected = edits.flatMap((edit) =>
        'conversationId' in edit
          ? [edit.conversationId]
          : edit.kind === 'adopt'
            ? [edit.target]
            : [],
      );
      try {
        await this.write(edits);
        for (const cid of affected) this.failedConversations.delete(cid);
      } catch (error) {
        for (const cid of affected) this.failedConversations.add(cid);
        // Restore the last committed state before retrying an identical value.
        // Edits accepted during the failed write still belong to the next batch.
        const saved = await readTimestampStore(this.storageService).catch(() => null);
        this.timestamps = saved?.times ?? new Map();
        for (const queued of this.staged) applyTimestampEdit(this.timestamps, queued);
        throw error;
      } finally {
        if (this.pending === done) this.pending = null;
      }
    });
    this.pending = done;
    return done;
  }

  clearOldTimestamps(conversationId: string): Promise<void> {
    return this.stage({ kind: 'clear', conversationId });
  }

  getLatestTimestampForConversation(conversationId: string): number | null {
    const conversationTimestamps = (this.provisional ?? this.timestamps).get(conversationId);
    if (!conversationTimestamps || conversationTimestamps.size === 0) return null;

    let latestTimestamp = -Infinity;
    conversationTimestamps.forEach((timestamp) => {
      if (timestamp > latestTimestamp) {
        latestTimestamp = timestamp;
      }
    });

    return Number.isFinite(latestTimestamp) ? latestTimestamp : null;
  }

  adoptTimestamps(
    sourceConversationId: string,
    targetConversationId: string,
    turnIds: TurnId[],
  ): Promise<void> {
    return this.stage({
      kind: 'adopt',
      source: sourceConversationId,
      target: targetConversationId,
      turnIds,
    });
  }
}

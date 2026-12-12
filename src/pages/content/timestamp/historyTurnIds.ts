import { StorageKeys } from '@/core/types/common';
import { sameItems } from '@/core/utils/array';
import { isRecord } from '@/core/utils/record';

import { isServerTurnId } from '../fork/turnId';

const MAX_CONVERSATIONS = 32;

interface StoredOrder {
  readonly turnIds: readonly string[];
  readonly updatedAt: number;
}

function readOrder(value: unknown): StoredOrder | null {
  if (!isRecord(value)) return null;
  const { turnIds, updatedAt } = value;
  if (
    !Array.isArray(turnIds) ||
    !turnIds.length ||
    !turnIds.every((id) => typeof id === 'string' && isServerTurnId(id))
  )
    return null;
  if (new Set(turnIds).size !== turnIds.length) return null;
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return null;
  return { turnIds, updatedAt };
}

/**
 * One account's ordered response ids. Only an order observed on this page
 * can follow its first account proof. A slot's stored history stays in its slot.
 */
export class HistoryTurnIds {
  private readonly orders = new Map<string, StoredOrder & { captured: boolean }>();
  private key: string | null;
  private release?: () => void;
  private pending = false;
  readonly ready: Promise<void>;

  constructor(
    private readonly account: { suffix: string; verified: boolean } | null,
    firstPage?: HistoryTurnIds,
  ) {
    if (firstPage) {
      for (const [cid, order] of firstPage.orders) {
        if (order.captured) this.orders.set(cid, order);
      }
    }
    this.key = account ? StorageKeys.GV_TURN_IDENTITY_CACHE + account.suffix : null;
    this.ready = new Promise((resolve) => {
      this.release = resolve;
      void this.load().then(resolve);
    });
    if (this.orders.size) void this.persist();
  }

  close(): void {
    // A consumer waiting for the old cache can immediately follow the new owner.
    this.key = null;
    this.release?.();
  }

  get(cid: string): readonly string[] | undefined {
    return this.orders.get(cid)?.turnIds;
  }

  /** A response matching a cached order is still fresh evidence of its origin. */
  capture(cid: string, turnIds: string[]): boolean {
    const previous = this.orders.get(cid);
    const changed = !previous || !sameItems(previous.turnIds, turnIds);
    if (changed || !previous.captured) {
      this.orders.set(cid, { turnIds, updatedAt: Date.now(), captured: true });
      this.prune();
    }
    if (changed) void this.persist();
    return changed;
  }

  private prune(): void {
    if (this.orders.size <= MAX_CONVERSATIONS) return;
    const newest = [...this.orders].sort(
      ([, a], [, b]) => Number(b.captured) - Number(a.captured) || b.updatedAt - a.updatedAt,
    );
    for (const [cid] of newest.slice(MAX_CONVERSATIONS)) this.orders.delete(cid);
  }

  private async load(): Promise<void> {
    if (!this.key) return;
    try {
      const result = await chrome.storage.local.get({ [this.key]: null });
      if (!this.key) return;
      const raw: unknown = result?.[this.key];
      if (raw == null) return;
      if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.conversations)) {
        this.key = null;
        return;
      }
      for (const [cid, value] of Object.entries(raw.conversations)) {
        // A late storage read cannot replace the current page's server order.
        if (!cid.startsWith('c_') || this.orders.has(cid)) continue;
        const order = readOrder(value);
        if (order) this.orders.set(cid, { ...order, captured: false });
      }
      this.prune();
    } catch {
      // Keep live captures, but never replace a snapshot we couldn't read.
      this.key = null;
    }
  }

  private async persist(): Promise<void> {
    // Legacy slot caches remain readable, but do not store a fresh order
    // where a different account could inherit it.
    if (!this.account?.verified || this.pending || !this.key) return;
    this.pending = true;
    // Include other conversations already stored for this account before replacing the snapshot.
    await this.ready;
    this.pending = false;
    if (!this.key) return;
    const conversations: Record<string, StoredOrder> = {};
    for (const [cid, { turnIds, updatedAt }] of this.orders) {
      conversations[cid] = { turnIds, updatedAt };
    }
    try {
      await chrome.storage.local.set({ [this.key]: { version: 1, conversations } });
    } catch {
      // Storage is an optimization. Keep the live map available.
    }
  }
}

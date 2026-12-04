/**
 * Trust tier of one locator key, classified by the strongest thing any consumer does with it.
 * - `A`: drives a host action (click, send, type, navigate, open a menu), supplies stored or
 *   exported data, or decides which conversation, turn, account or folder an operation uses.
 *   A Tier A consumer proves the result and its owner from independent native or bundled
 *   evidence before acting; a node found by a remote query proves nothing by itself.
 * - `B`: only positions, mounts, aligns or avoids Voyager's own UI; zero matches fall back.
 * - `S6`: a packaged protocol that never travels online.
 * A mixed-use locator is Tier A unless placement gets its own key.
 */
export type TrustTier = 'A' | 'B' | 'S6';

export interface TrustEntry {
  readonly tier: TrustTier;
  /** Per-key judgment; required for every key that stays packaged: why it cannot go online. */
  readonly why?: string;
}

export type TrustMap = Readonly<Record<string, TrustEntry>>;

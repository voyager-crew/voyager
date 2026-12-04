/**
 * Trust tier of one locator key; see `src/core/selectors/README.md` for how to choose.
 * - `A`: drives a host action, supplies stored or exported data, or decides ownership.
 * - `B`: only places, aligns or avoids Voyager's own UI.
 * - `S6`: a packaged protocol (design §6) that never travels online.
 */
export type TrustTier = 'A' | 'B' | 'S6';

export interface TrustEntry {
  readonly tier: TrustTier;
  /** Per-key judgment; required for every key that stays packaged: why it cannot go online. */
  readonly why?: string;
}

export type TrustMap = Readonly<Record<string, TrustEntry>>;

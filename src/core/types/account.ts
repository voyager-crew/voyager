import type { PackagedSiteId } from '../runtime/packagedHosts';
import { StorageKeys } from './common';

/** Only packaged sites have a per-account switch. Its key is persisted in storage.sync. */
export const ACCOUNT_ISOLATION_KEYS = {
  gemini: StorageKeys.GV_ACCOUNT_ISOLATION_ENABLED_GEMINI,
  aistudio: StorageKeys.GV_ACCOUNT_ISOLATION_ENABLED_AISTUDIO,
} as const satisfies Record<PackagedSiteId, string>;

export type AccountPlatform = keyof typeof ACCOUNT_ISOLATION_KEYS;

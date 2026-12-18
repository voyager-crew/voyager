import browser from 'webextension-polyfill';

import { sanitizeCustomWebsites } from './customWebsites';

/**
 * Sites the popup is adding while the browser asks for their access. The
 * background's grant handler reads these so a grant for `*.example.org` never
 * writes a wider `example.org` entry over the `example.org:3000` being saved.
 */
export const PENDING_CUSTOM_WEBSITES_KEY = 'gvPendingCustomWebsites';

/** A popup closed by the prompt never clears its entry; it lapses after this. */
const PENDING_TTL_MS = 5 * 60 * 1000;

type PendingMap = Record<string, number>;

function liveEntries(value: unknown, now: number): PendingMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const live: PendingMap = {};
  for (const [domain, expiresAt] of Object.entries(value)) {
    if (typeof expiresAt === 'number' && expiresAt > now) live[domain] = expiresAt;
  }
  return live;
}

async function update(change: (pending: PendingMap) => PendingMap): Promise<void> {
  const now = Date.now();
  const stored = await browser.storage.local.get(PENDING_CUSTOM_WEBSITES_KEY);
  const next = change(liveEntries(stored[PENDING_CUSTOM_WEBSITES_KEY], now));
  if (Object.keys(next).length) {
    await browser.storage.local.set({ [PENDING_CUSTOM_WEBSITES_KEY]: next });
  } else {
    await browser.storage.local.remove(PENDING_CUSTOM_WEBSITES_KEY);
  }
}

/**
 * Marks `domains` as being added. Starts the write without waiting, so Safari
 * and Firefox can still ask for access as the click's first await. Returns the
 * clean-up, to call once the entries are saved or given up.
 */
export function markCustomWebsitesPending(domains: readonly string[]): () => Promise<void> {
  const marking = update((pending) => {
    const expiresAt = Date.now() + PENDING_TTL_MS;
    return {
      ...pending,
      ...Object.fromEntries(domains.map((domain) => [domain, expiresAt])),
    };
  }).catch(() => undefined);
  return async () => {
    await marking;
    await update((pending) => {
      const rest = { ...pending };
      for (const domain of domains) delete rest[domain];
      return rest;
    }).catch(() => undefined);
  };
}

/** The sites being added now. Throws when storage cannot be read. */
export async function readPendingCustomWebsites(): Promise<string[]> {
  const stored = await browser.storage.local.get(PENDING_CUSTOM_WEBSITES_KEY);
  return sanitizeCustomWebsites(
    Object.keys(liveEntries(stored[PENDING_CUSTOM_WEBSITES_KEY], Date.now())),
  );
}

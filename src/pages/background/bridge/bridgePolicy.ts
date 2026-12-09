/**
 * Bridge policy (spec §3.5): whether an op may run right now. Recomputed before
 * every dispatch from storage, never from an adapter snapshot a handler holds.
 */
import { StorageKeys } from '@/core/types/common';
import {
  BRIDGE_SITES,
  type BridgeSite,
  type ErrorCode,
  type OpName,
  isOpName,
  isPolicyExemptOp,
} from '@/features/bridge/protocol';
import { CHATGPT_LOCAL_BRIDGE_PLUGIN_ID } from '@/features/plugins/builtin/chatgptLocalBridge/manifest';
import {
  type HostCatalogCacheEntry,
  siteAdapterFromEntry,
} from '@/features/plugins/remote/hostCatalogCache';
import { isPluginEnabled } from '@/features/plugins/storage/pluginDefaults';
import type { SiteAdapter } from '@/features/plugins/types';

import {
  BRIDGE_SITE_TABLE,
  type BridgeSiteMeta,
  pluginStateEntries,
  resolveBridgeSite,
} from './bridgeSites';
import type { StorageAreaLike } from './bridgeTaskStore';

export const BRIDGE_PLUGIN_ID = CHATGPT_LOCAL_BRIDGE_PLUGIN_ID;
export const BRIDGE_POLICY_HOST = 'chatgpt.com';
export const CHATGPT_ORIGIN_PATTERN = 'https://chatgpt.com/*';
export const LOOPBACK_ORIGIN_PATTERN = 'http://127.0.0.1/*';
export const POLICY_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const POLICY_REFRESH_AGE_MS = 6 * 60 * 60 * 1000;

export interface PolicyHighWater {
  readonly revision: number;
  readonly allow: readonly OpName[];
}

export type PolicyVerdict =
  | {
      readonly state: 'allowed';
      readonly source: 'remote' | 'packaged';
      readonly revision: number;
      readonly fetchedAt: number | null;
      readonly allow: readonly OpName[];
    }
  | {
      readonly state: 'denied';
      readonly code: Extract<ErrorCode, 'policy-denied' | 'policy-stale'>;
      readonly reason: string;
      readonly revision: number | null;
      readonly fetchedAt: number | null;
    };

export interface PolicyEvaluationInput {
  readonly entry: HostCatalogCacheEntry | null;
  readonly extensionVersion: string;
  readonly packaged: SiteAdapter | null;
  readonly highWater: PolicyHighWater | null;
  readonly now: number;
  readonly neverExpires?: boolean;
  readonly revisionFloor?: number;
  readonly pluginId?: string;
}

export interface PolicyEvaluation {
  readonly verdict: PolicyVerdict;
  readonly nextHighWater?: PolicyHighWater;
}

const deny = (
  code: 'policy-denied' | 'policy-stale',
  reason: string,
  revision: number | null = null,
  fetchedAt: number | null = null,
): PolicyVerdict => ({ state: 'denied', code, reason, revision, fetchedAt });

function packagedFallback(
  input: PolicyEvaluationInput,
  remoteDenial: PolicyVerdict,
): PolicyVerdict {
  const packaged = input.packaged;
  const unstamped = (packaged?.catalogRevision ?? 0) === 0;
  if (!unstamped || !packaged?.bridge) return remoteDenial;
  const allow = packaged.bridge.allow;
  if (allow.length === 0) return deny('policy-denied', 'packaged policy allows nothing', 0);
  return { state: 'allowed', source: 'packaged', revision: 0, fetchedAt: null, allow };
}

/** ChatGPT bridge policy evaluation (remote catalog with high-water mark). */
export function evaluateBridgePolicy(input: PolicyEvaluationInput): PolicyEvaluation {
  const { entry, highWater, now } = input;
  const floor = input.revisionFloor ?? input.packaged?.catalogRevision ?? 0;
  if (!entry || entry.status === 'unknown') {
    return { verdict: packagedFallback(input, deny('policy-stale', 'no catalog fetched yet')) };
  }
  if (entry.status === 'missing') {
    return { verdict: packagedFallback(input, deny('policy-denied', 'no catalog published')) };
  }
  if (entry.extensionVersion !== input.extensionVersion) {
    return {
      verdict: packagedFallback(input, deny('policy-stale', 'catalog from another version')),
    };
  }
  const site = siteAdapterFromEntry(entry, input.extensionVersion);
  const rejectedRevision =
    entry.rejectedBridgeRevision ??
    (!site && entry.site?.bridge !== undefined ? (entry.site.catalogRevision ?? 0) : undefined);
  if (!site && rejectedRevision === undefined) {
    return { verdict: packagedFallback(input, deny('policy-denied', 'no valid site')) };
  }

  const revision = rejectedRevision ?? site?.catalogRevision ?? 0;
  const fetchedAt = entry.fetchedAt;
  if (revision === 0 || revision < floor) {
    return {
      verdict:
        rejectedRevision !== undefined
          ? deny('policy-denied', 'published bridge policy has no valid site', revision, fetchedAt)
          : packagedFallback(
              input,
              deny('policy-stale', 'catalog is older than this build', revision, fetchedAt),
            ),
    };
  }
  if (highWater && revision < highWater.revision) {
    return { verdict: deny('policy-stale', 'catalog revision went back', revision, fetchedAt) };
  }

  const revoked = entry.revoked?.includes(input.pluginId ?? BRIDGE_PLUGIN_ID) ?? false;
  const published = revoked || rejectedRevision !== undefined ? [] : (site?.bridge?.allow ?? []);
  const raised = !highWater || revision > highWater.revision;
  const allow = raised ? published : highWater.allow.filter((op) => published.includes(op));
  const nextHighWater =
    raised || allow.length < highWater.allow.length ? { revision, allow: [...allow] } : undefined;

  let verdict: PolicyVerdict;
  if (!input.neverExpires && (now - fetchedAt > POLICY_MAX_AGE_MS || fetchedAt > now + 60_000)) {
    verdict = deny('policy-stale', 'policy older than 24 hours', revision, fetchedAt);
  } else if (revoked) {
    verdict = deny('policy-denied', 'bridge plugin was revoked', revision, fetchedAt);
  } else if (rejectedRevision !== undefined || !site?.bridge) {
    verdict = deny('policy-denied', 'catalog has no valid bridge policy', revision, fetchedAt);
  } else if (allow.length === 0) {
    verdict = deny('policy-denied', 'policy allows nothing', revision, fetchedAt);
  } else {
    verdict = { state: 'allowed', source: 'remote', revision, fetchedAt, allow };
  }
  return nextHighWater ? { verdict, nextHighWater } : { verdict };
}

/** Google AI can use bundled ops until the maintainer publishes a bridge policy.
 * Once a remote policy is supplied, it is authoritative, including invalid or
 * empty policies, expiry, and rollback. A missing section after publication
 * must not restore bundled permissions.
 */
export function evaluateSiteBridgePolicy(
  meta: BridgeSiteMeta,
  entry: HostCatalogCacheEntry | null,
  extensionVersion: string,
  highWater: PolicyHighWater | null,
  now: number,
  neverExpires?: boolean,
  revisionFloor?: number,
): PolicyEvaluation {
  const published =
    entry?.site?.bridge !== undefined || entry?.rejectedBridgeRevision !== undefined;
  const revoked = entry?.revoked?.includes(meta.pluginId) ?? false;
  if (published || highWater || revoked) {
    return evaluateBridgePolicy({
      entry,
      extensionVersion,
      packaged: null,
      highWater,
      now,
      neverExpires,
      revisionFloor,
      pluginId: meta.pluginId,
    });
  }
  return {
    verdict: {
      state: 'allowed',
      source: 'packaged',
      revision: 1,
      fetchedAt: null,
      allow: meta.bundledAllow,
    },
  };
}

export function parseHighWater(raw: unknown): PolicyHighWater | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { revision, allow } = raw as { revision?: unknown; allow?: unknown };
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) return null;
  return { revision, allow: Array.isArray(allow) ? allow.filter(isOpName) : [] };
}

export interface SiteGateStatus {
  readonly enabled: boolean;
  readonly hostPermission: boolean;
  readonly verdict: PolicyVerdict;
}

export interface BridgeGateStatus {
  readonly enabled: boolean;
  readonly permissions: { readonly chatgpt: boolean; readonly loopback: boolean };
  readonly verdict: PolicyVerdict;
  readonly onlineUpdatesEnabled: boolean;
  readonly sites: Readonly<Record<BridgeSite, SiteGateStatus>>;
}

export interface BridgePolicyDeps {
  readonly local: StorageAreaLike;
  readonly loadEntry: () => Promise<HostCatalogCacheEntry | null>;
  readonly loadSiteEntry?: (host: string) => Promise<HostCatalogCacheEntry | null>;
  readonly packaged: SiteAdapter | null;
  readonly extensionVersion: string;
  readonly hasOrigin: (pattern: string) => Promise<boolean>;
  readonly refreshCatalog: () => Promise<unknown>;
  readonly refreshSiteCatalog?: (host: string) => Promise<unknown>;
  readonly loadOnlineUpdatesEnabled: () => Promise<boolean>;
  readonly now?: () => number;
  readonly neverExpires?: boolean;
}

export interface BridgePolicy {
  status(): Promise<BridgeGateStatus>;
  observeCatalogEntry(site: BridgeSite, entry: HostCatalogCacheEntry | null): Promise<void>;
  checkOp(op: OpName, site?: BridgeSite): Promise<{ code: ErrorCode; message: string } | null>;
  refresh(): Promise<void>;
  refreshIfOld(site?: BridgeSite): Promise<void>;
}

function selectSummaryVerdict(sites: Readonly<Record<BridgeSite, SiteGateStatus>>): PolicyVerdict {
  const enabledSites = BRIDGE_SITES.filter((site) => sites[site].enabled);
  const allowedEnabled = enabledSites.find((site) => sites[site].verdict.state === 'allowed');
  if (allowedEnabled) return sites[allowedEnabled].verdict;
  if (sites.chatgpt.enabled) return sites.chatgpt.verdict;
  if (enabledSites.length > 0) return sites[enabledSites[0]].verdict;
  return sites.chatgpt.verdict;
}

export function createBridgePolicy(deps: BridgePolicyDeps): BridgePolicy {
  const now = deps.now ?? (() => Date.now());
  let highWaterWrite: Promise<unknown> = Promise.resolve();
  let catalogObservations: Promise<void> = Promise.resolve();
  const acceptedHighWater = new Map<BridgeSite, PolicyHighWater>();
  const higher = (a: PolicyHighWater | null, b: PolicyHighWater | null): PolicyHighWater | null => {
    if (!a) return b;
    if (!b || a.revision > b.revision) return a;
    if (b.revision > a.revision) return b;
    // Equal revision is monotonic: intersect, including after concurrent writes.
    return { revision: a.revision, allow: a.allow.filter((op) => b.allow.includes(op)) };
  };

  const readLocal = async (key: string): Promise<unknown> => (await deps.local.get(key))[key];

  const evaluateSite = async (
    site: BridgeSite,
    entry: HostCatalogCacheEntry | null,
  ): Promise<PolicyVerdict> => {
    const key =
      site === 'chatgpt'
        ? StorageKeys.BRIDGE_POLICY_HIGH_WATER
        : `${StorageKeys.BRIDGE_SITE_POLICY_HIGH_WATER_PREFIX}${site}`;
    const rawHighWater = await readLocal(key);
    const highWater = higher(parseHighWater(rawHighWater), acceptedHighWater.get(site) ?? null);
    const evaluation =
      site === 'chatgpt'
        ? evaluateBridgePolicy({
            entry,
            extensionVersion: deps.extensionVersion,
            packaged: deps.packaged,
            highWater,
            now: now(),
            neverExpires: deps.neverExpires,
          })
        : evaluateSiteBridgePolicy(
            BRIDGE_SITE_TABLE[site],
            entry,
            deps.extensionVersion,
            highWater,
            now(),
            deps.neverExpires,
            deps.packaged?.catalogRevision,
          );
    const next = evaluation.nextHighWater;
    if (next) {
      const accepted = higher(acceptedHighWater.get(site) ?? null, next);
      if (accepted) acceptedHighWater.set(site, accepted);
      const write = async () => {
        const stored = parseHighWater(await readLocal(key));
        const merged = higher(stored, next);
        if (
          !merged ||
          (stored?.revision === merged.revision && stored.allow.length === merged.allow.length)
        )
          return;
        await deps.local.set({ [key]: merged });
      };
      const run = highWaterWrite.then(write, write);
      highWaterWrite = run.catch(() => undefined);
      await highWaterWrite;
    }
    return evaluation.verdict;
  };

  const hasAnyOrigin = async (patterns: readonly string[]): Promise<boolean> => {
    const checks = await Promise.all(
      patterns.map((pattern) => deps.hasOrigin(pattern).catch(() => false)),
    );
    return checks.some(Boolean);
  };

  // Consume the event snapshot in arrival order. Reading storage again after an
  // await could miss a briefly published revocation that a stale copy replaced.
  const observeCatalogEntry = (site: BridgeSite, entry: HostCatalogCacheEntry | null) => {
    const observe = async () => {
      await evaluateSite(site, entry);
    };
    const pending = catalogObservations.then(observe, observe);
    catalogObservations = pending.catch(() => undefined);
    return pending;
  };

  const status = async (): Promise<BridgeGateStatus> => {
    await catalogObservations;
    const [stateRaw, onlineRaw, loopback, chatgptVerdict, ...otherSiteResults] = await Promise.all([
      readLocal(StorageKeys.PLUGINS_STATE),
      deps.loadOnlineUpdatesEnabled().catch(() => true),
      deps.hasOrigin(LOOPBACK_ORIGIN_PATTERN).catch(() => false),
      deps.loadEntry().then((entry) => evaluateSite('chatgpt', entry)),
      ...BRIDGE_SITES.map(async (site) => {
        const meta = BRIDGE_SITE_TABLE[site];
        const [hostPermission, entry] = await Promise.all([
          hasAnyOrigin(meta.hostPatterns),
          meta.policyMode === 'remote-catalog'
            ? Promise.resolve(null)
            : (deps.loadSiteEntry?.(meta.catalogHost) ?? Promise.resolve(null)),
        ]);
        return { site, meta, hostPermission, entry };
      }),
    ]);
    const state = pluginStateEntries(stateRaw);
    const sites = {} as Record<BridgeSite, SiteGateStatus>;
    for (const item of otherSiteResults) {
      const enabled = isPluginEnabled(state, item.meta.pluginId);
      const verdict =
        item.meta.policyMode === 'remote-catalog'
          ? chatgptVerdict
          : await evaluateSite(item.site, item.entry);
      sites[item.site] = { enabled, hostPermission: item.hostPermission, verdict };
    }
    return {
      enabled: BRIDGE_SITES.some((site) => sites[site].enabled),
      permissions: { chatgpt: sites.chatgpt.hostPermission, loopback },
      verdict: selectSummaryVerdict(sites),
      onlineUpdatesEnabled: onlineRaw,
      sites,
    };
  };

  const refresh = async (): Promise<void> => {
    try {
      await deps.refreshCatalog();
    } catch {
      // A failed check leaves the cached policy as it was.
    }
  };

  return {
    status,
    observeCatalogEntry,
    checkOp: async (op, site) => {
      const gate = await status();
      if (isPolicyExemptOp(op)) {
        if (!gate.enabled) return { code: 'bridge-disabled', message: 'The local bridge is off.' };
        return gate.permissions.loopback
          ? null
          : { code: 'permission-missing', message: 'Missing 127.0.0.1 access.' };
      }
      const target = resolveBridgeSite(site);
      const siteGate = gate.sites[target];
      if (!siteGate.enabled) {
        return { code: 'bridge-disabled', message: `The ${target} bridge is off.` };
      }
      if (!siteGate.hostPermission || !gate.permissions.loopback) {
        return {
          code: 'permission-missing',
          message: `Missing ${BRIDGE_SITE_TABLE[target].catalogHost} or 127.0.0.1 access.`,
        };
      }
      const verdict = siteGate.verdict;
      if (verdict.state === 'denied') {
        const hint =
          verdict.code === 'policy-stale' && !gate.onlineUpdatesEnabled
            ? ' Turn on online plugin updates so the policy can refresh.'
            : '';
        return { code: verdict.code, message: `Bridge policy: ${verdict.reason}.${hint}` };
      }
      if (!verdict.allow.includes(op)) {
        return { code: 'policy-denied', message: `The bridge policy does not allow ${op}.` };
      }
      return null;
    },
    refresh,
    refreshIfOld: async (site) => {
      const target = resolveBridgeSite(site);
      if (target === 'chatgpt') {
        const entry = await deps.loadEntry();
        if (!entry || now() - entry.fetchedAt > POLICY_REFRESH_AGE_MS) await refresh();
        return;
      }
      if (!deps.loadSiteEntry || !deps.refreshSiteCatalog) return;
      const host = BRIDGE_SITE_TABLE[target].catalogHost;
      const entry = await deps.loadSiteEntry(host);
      if (!entry || now() - entry.fetchedAt > POLICY_REFRESH_AGE_MS) {
        try {
          await deps.refreshSiteCatalog(host);
        } catch {
          // Google AI sites keep working on bundled policy when offline/404.
        }
      }
    },
  };
}

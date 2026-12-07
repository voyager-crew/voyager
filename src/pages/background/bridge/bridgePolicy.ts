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
  const floor = input.packaged?.catalogRevision ?? 0;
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
  if (!site) return { verdict: packagedFallback(input, deny('policy-denied', 'no valid site')) };

  const revision = site.catalogRevision ?? 0;
  const fetchedAt = entry.fetchedAt;
  if (revision === 0 || revision < floor) {
    return {
      verdict: packagedFallback(
        input,
        deny('policy-stale', 'catalog is older than this build', revision, fetchedAt),
      ),
    };
  }
  if (highWater && revision < highWater.revision) {
    return { verdict: deny('policy-stale', 'catalog revision went back', revision, fetchedAt) };
  }

  const published = site.bridge?.allow ?? [];
  const raised = !highWater || revision > highWater.revision;
  const nextHighWater = raised ? { revision, allow: [...published] } : undefined;
  const allow = raised ? published : published.filter((op) => highWater.allow.includes(op));

  let verdict: PolicyVerdict;
  if (!input.neverExpires && (now - fetchedAt > POLICY_MAX_AGE_MS || fetchedAt > now + 60_000)) {
    verdict = deny('policy-stale', 'policy older than 24 hours', revision, fetchedAt);
  } else if (!site.bridge) {
    verdict = deny('policy-denied', 'catalog has no valid bridge policy', revision, fetchedAt);
  } else if (allow.length === 0) {
    verdict = deny('policy-denied', 'policy allows nothing', revision, fetchedAt);
  } else {
    verdict = { state: 'allowed', source: 'remote', revision, fetchedAt, allow };
  }
  return nextHighWater ? { verdict, nextHighWater } : { verdict };
}

/** Google AI sites use a fresh remote `bridge` section when published, else bundled ops. */
export function evaluateSiteBridgePolicy(
  meta: BridgeSiteMeta,
  entry: HostCatalogCacheEntry | null,
  extensionVersion: string,
): PolicyVerdict {
  if (entry?.status === 'ok' && entry.extensionVersion === extensionVersion) {
    const site = siteAdapterFromEntry(entry, extensionVersion);
    const revision = site?.catalogRevision ?? 1;
    if (site?.bridge) {
      if (site.bridge.allow.length === 0) {
        return deny('policy-denied', 'policy allows nothing', revision, entry.fetchedAt);
      }
      return {
        state: 'allowed',
        source: 'remote',
        revision,
        fetchedAt: entry.fetchedAt,
        allow: site.bridge.allow,
      };
    }
    return {
      state: 'allowed',
      source: 'packaged',
      revision,
      fetchedAt: entry.fetchedAt,
      allow: meta.bundledAllow,
    };
  }
  return {
    state: 'allowed',
    source: 'packaged',
    revision: 1,
    fetchedAt: entry?.fetchedAt ?? null,
    allow: meta.bundledAllow,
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
  let acceptedHighWater: PolicyHighWater | null = null;
  const higher = (a: PolicyHighWater | null, b: PolicyHighWater | null) =>
    !a ? b : !b || a.revision >= b.revision ? a : b;

  const readLocal = async (key: string): Promise<unknown> => (await deps.local.get(key))[key];

  const evaluateChatGpt = async (): Promise<PolicyVerdict> => {
    const [entry, rawHighWater] = await Promise.all([
      deps.loadEntry(),
      readLocal(StorageKeys.BRIDGE_POLICY_HIGH_WATER),
    ]);
    const evaluation = evaluateBridgePolicy({
      entry,
      extensionVersion: deps.extensionVersion,
      packaged: deps.packaged,
      highWater: higher(parseHighWater(rawHighWater), acceptedHighWater),
      now: now(),
      neverExpires: deps.neverExpires,
    });
    const next = evaluation.nextHighWater;
    if (next) {
      acceptedHighWater = higher(acceptedHighWater, next);
      const write = async () => {
        const stored = parseHighWater(await readLocal(StorageKeys.BRIDGE_POLICY_HIGH_WATER));
        if (stored && stored.revision >= next.revision) return;
        await deps.local.set({ [StorageKeys.BRIDGE_POLICY_HIGH_WATER]: next });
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

  const status = async (): Promise<BridgeGateStatus> => {
    const [stateRaw, onlineRaw, loopback, chatgptVerdict, ...otherSiteResults] = await Promise.all([
      readLocal(StorageKeys.PLUGINS_STATE),
      deps.loadOnlineUpdatesEnabled().catch(() => true),
      deps.hasOrigin(LOOPBACK_ORIGIN_PATTERN).catch(() => false),
      evaluateChatGpt(),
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
          : evaluateSiteBridgePolicy(item.meta, item.entry, deps.extensionVersion);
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import browser from 'webextension-polyfill';

import { GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS } from '@/features/bridge/mediaOrigins';
import { clampParallelJobs } from '@/features/bridge/parallelJobs';
import {
  BRIDGE_SITES,
  type BridgeSite,
  CATALOG_REFRESH_DEFAULT_HOST,
  type ErrorCode,
  type OpName,
  isBridgeSite,
  isErrorCode,
  isOpName,
} from '@/features/bridge/protocol';
import type {
  BridgeEnableRefreshMessage,
  BridgePairIntentMessage,
  BridgePairMessage,
  BridgeSetParallelMessage,
  BridgeStatusMessage,
  BridgeUnpairMessage,
} from '@/features/bridge/runtimeMessages';
import { CHATGPT_LOCAL_BRIDGE_PLUGIN_ID } from '@/features/plugins/builtin/chatgptLocalBridge/manifest';
import {
  AISTUDIO_LOCAL_BRIDGE_MANIFEST,
  AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID,
  FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
  GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
  GEMINI_LOCAL_BRIDGE_MANIFEST,
  NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
} from '@/features/plugins/builtin/googleAiLocalBridge/manifests';
import { subscribeHostCatalog } from '@/features/plugins/remote/hostCatalogCache';
import { isPluginEnabled } from '@/features/plugins/storage/pluginDefaults';
import {
  type PluginStateMap,
  loadPluginState,
  subscribePluginState,
} from '@/features/plugins/storage/pluginState';

import { setPluginEnabledWithSiteAccess } from '../utils/pluginEnablement';

export const BRIDGE_PLUGIN_IDS: readonly string[] = [
  CHATGPT_LOCAL_BRIDGE_PLUGIN_ID,
  GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
  FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
  NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
  AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID,
];

export { CHATGPT_LOCAL_BRIDGE_PLUGIN_ID };

export const BRIDGE_HOST_ORIGINS: readonly string[] = ['http://127.0.0.1/*'];
export const BRIDGE_STATUS_POLL_MS = 3_000;

export type BridgeServerState = 'online' | 'offline' | 'unknown';
export type BridgePolicyState = 'allowed' | 'denied' | 'stale' | 'unknown';
export type BridgeUpgradeSide = 'extension' | 'cli';

export interface BridgeSitePopupStatus {
  readonly enabled: boolean;
  readonly permission: boolean;
  readonly policy: BridgePolicyState;
}

export interface BridgeStatus {
  readonly permission: boolean;
  readonly paired: {
    readonly serverId: string;
    readonly port: number;
    readonly pairedAt: number;
  } | null;
  readonly server: BridgeServerState;
  readonly lastPollAt?: number;
  readonly policy: BridgePolicyState;
  readonly onlineUpdatesEnabled: boolean;
  readonly parallel: boolean;
  readonly parallelJobs: number;
  readonly activeTasks: readonly BridgeActiveTask[];
  readonly sites?: Readonly<Partial<Record<BridgeSite, BridgeSitePopupStatus>>>;
  readonly lastError?: { readonly code: ErrorCode; readonly upgrade?: BridgeUpgradeSide };
}

export interface BridgeActiveTask {
  readonly jobId: string;
  readonly op: OpName;
  readonly site?: BridgeSite;
}

export type BridgeActionResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: ErrorCode | 'no-response';
      readonly upgrade?: BridgeUpgradeSide;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function upgradeSide(value: unknown): BridgeUpgradeSide | undefined {
  return value === 'extension' || value === 'cli' ? value : undefined;
}

function readPaired(value: unknown): BridgeStatus['paired'] {
  if (!isRecord(value) || typeof value.serverId !== 'string') return null;
  const port = finiteNumber(value.port);
  const pairedAt = finiteNumber(value.pairedAt);
  if (port === undefined || pairedAt === undefined) return null;
  return { serverId: value.serverId, port, pairedAt };
}

function readActiveTasks(value: unknown): BridgeActiveTask[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((task: unknown) =>
    isRecord(task) && typeof task.jobId === 'string' && isOpName(task.op)
      ? [
          {
            jobId: task.jobId,
            op: task.op,
            ...(isBridgeSite(task.site) ? { site: task.site } : {}),
          },
        ]
      : [],
  );
}

function readPolicyState(value: unknown): BridgePolicyState {
  return value === 'allowed' || value === 'denied' || value === 'stale' ? value : 'unknown';
}

function readSites(value: unknown): BridgeStatus['sites'] {
  if (!isRecord(value)) return undefined;
  const result: Partial<Record<BridgeSite, BridgeSitePopupStatus>> = {};
  let any = false;
  for (const site of BRIDGE_SITES) {
    const entry = value[site];
    if (!isRecord(entry)) continue;
    result[site] = {
      enabled: entry.enabled === true,
      permission: entry.permission === true,
      policy: readPolicyState(entry.policy),
    };
    any = true;
  }
  return any ? result : undefined;
}

function readLastError(value: unknown): BridgeStatus['lastError'] {
  if (!isRecord(value) || !isErrorCode(value.code)) return undefined;
  const upgrade = upgradeSide(value.upgrade);
  return upgrade ? { code: value.code, upgrade } : { code: value.code };
}

export function parseBridgeStatus(response: unknown): BridgeStatus | null {
  if (!isRecord(response) || response.ok !== true || !isRecord(response.data)) return null;
  const data = response.data;
  const server: BridgeServerState =
    data.server === 'online' || data.server === 'offline' ? data.server : 'unknown';
  const lastPollAt = finiteNumber(data.lastPollAt);
  const sites = readSites(data.sites);
  const lastError = readLastError(data.lastError);
  return {
    permission: data.permission === true,
    paired: readPaired(data.paired),
    server,
    policy: readPolicyState(data.policy),
    onlineUpdatesEnabled: data.onlineUpdatesEnabled === true,
    parallel: data.parallel === true,
    parallelJobs: clampParallelJobs(data.parallelJobs),
    activeTasks: readActiveTasks(data.activeTasks),
    ...(sites ? { sites } : {}),
    ...(lastPollAt !== undefined ? { lastPollAt } : {}),
    ...(lastError ? { lastError } : {}),
  };
}

function parseActionResult(response: unknown): BridgeActionResult {
  if (!isRecord(response)) return { ok: false, code: 'no-response' };
  if (response.ok === true) return { ok: true };
  const error = response.error;
  if (!isRecord(error) || !isErrorCode(error.code)) return { ok: false, code: 'no-response' };
  const upgrade = isRecord(error.details) ? upgradeSide(error.details.upgrade) : undefined;
  return upgrade ? { ok: false, code: error.code, upgrade } : { ok: false, code: error.code };
}

async function sendAction(
  message:
    | BridgePairMessage
    | BridgeUnpairMessage
    | BridgeEnableRefreshMessage
    | BridgeSetParallelMessage,
): Promise<BridgeActionResult> {
  try {
    return parseActionResult(await browser.runtime.sendMessage(message));
  } catch {
    return { ok: false, code: 'no-response' };
  }
}

export async function pairBridge(port: number, code: string): Promise<BridgeActionResult> {
  const intent: BridgePairIntentMessage = { type: 'gv.bridge.pairIntent', port, code };
  void browser.runtime.sendMessage(intent).catch(() => {});
  let granted = false;
  try {
    granted = await browser.permissions.request({ origins: [...BRIDGE_HOST_ORIGINS] });
  } catch {
    granted = false;
  }
  if (!granted) return { ok: false, code: 'permission-missing' };
  return sendAction({ type: 'gv.bridge.pair', port, code });
}

export async function requestBridgeAccess(): Promise<boolean> {
  try {
    return await browser.permissions.request({ origins: [...BRIDGE_HOST_ORIGINS] });
  } catch {
    return false;
  }
}

export function unpairBridge(): Promise<BridgeActionResult> {
  return sendAction({ type: 'gv.bridge.unpair' });
}

export function enableBridgeRefresh(): Promise<BridgeActionResult> {
  return sendAction({ type: 'gv.bridge.enableRefresh' });
}

export interface BridgeParallelChange {
  readonly enabled?: boolean;
  readonly jobs?: number;
}

export function setBridgeParallel(change: BridgeParallelChange): Promise<BridgeActionResult> {
  return sendAction({ type: 'gv.bridge.setParallel', ...change });
}

/**
 * Switch state and writer for the official Local Bridge row (`gvPluginsState`):
 * Gemini's, or AI Studio's on an AI Studio tab, since the two sites share the list.
 */
export function useLocalBridgeControl(pluginState: PluginStateMap, aiStudio = false) {
  const manifest = aiStudio ? AISTUDIO_LOCAL_BRIDGE_MANIFEST : GEMINI_LOCAL_BRIDGE_MANIFEST;
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  useEffect(() => {
    setOptimistic(null);
  }, [pluginState]);
  const enabled = optimistic ?? isPluginEnabled(pluginState, manifest.id);
  const setEnabled = useCallback(
    (next: boolean) => {
      void setPluginEnabledWithSiteAccess(manifest, next, undefined, setOptimistic).then(
        (outcome) => {
          if (outcome !== 'enabled' && outcome !== 'disabled') setOptimistic(null);
        },
      );
    },
    [manifest],
  );
  return useMemo(() => ({ enabled, setEnabled }), [enabled, setEnabled]);
}

const GOOGLE_BRIDGE_PLUGIN_IDS: readonly string[] = [
  GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
  FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
  NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
];

const MEDIA_ACCESS = { origins: [...GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS] };

/**
 * The optional hosts Google AI sites serve generated video and audio from.
 * Turning a bridge on never asks for them; the Local Bridge card offers them
 * while a Google AI bridge is on and they are missing. `request` must be the
 * click's first await, as Firefox requires.
 */
export function useGoogleBridgeMediaAccess(): {
  readonly missing: boolean;
  readonly request: () => Promise<boolean>;
} {
  const [googleOn, setGoogleOn] = useState(false);
  const [granted, setGranted] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    const anyOn = (state: Record<string, { enabled?: boolean }>) =>
      GOOGLE_BRIDGE_PLUGIN_IDS.some((id) => isPluginEnabled(state, id));
    void loadPluginState().then((state) => {
      if (active) setGoogleOn(anyOn(state));
    });
    const unsubscribe = subscribePluginState((state) => setGoogleOn(anyOn(state)));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    const permissions = browser.permissions;
    if (!googleOn || !permissions?.contains) return;
    let active = true;
    const check = (): void => {
      void permissions.contains(MEDIA_ACCESS).then(
        (held) => {
          if (active) setGranted(held);
        },
        // An unknown answer hides the offer rather than nagging.
        () => {
          if (active) setGranted(true);
        },
      );
    };
    check();
    permissions.onAdded?.addListener(check);
    permissions.onRemoved?.addListener(check);
    return () => {
      active = false;
      permissions.onAdded?.removeListener(check);
      permissions.onRemoved?.removeListener(check);
    };
  }, [googleOn]);
  const request = useCallback(async (): Promise<boolean> => {
    try {
      const held = await browser.permissions.request(MEDIA_ACCESS);
      setGranted(held);
      return held;
    } catch {
      return false;
    }
  }, []);
  return { missing: googleOn && granted === false, request };
}

/** Whether ANY of the 5 bridge builtins is on, following later toggles in plugin state. */
export function useBridgePluginEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    const anyOn = (state: Record<string, { enabled?: boolean }>) =>
      BRIDGE_PLUGIN_IDS.some((id) => isPluginEnabled(state, id));
    void loadPluginState().then((state) => {
      if (active) setEnabled(anyOn(state));
    });
    const unsubscribe = subscribePluginState((state) => {
      setEnabled(anyOn(state));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return enabled;
}

export function useBridgeStatus(active: boolean) {
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const mounted = useRef(true);

  const refresh = useCallback(async (): Promise<void> => {
    const message: BridgeStatusMessage = { type: 'gv.bridge.status' };
    try {
      const next = parseBridgeStatus(await browser.runtime.sendMessage(message));
      if (mounted.current && next) setStatus(next);
    } catch {
      // The service worker may be restarting; the next tick asks again.
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (!active)
      return () => {
        mounted.current = false;
      };
    void refresh();
    const timer = setInterval(() => void refresh(), BRIDGE_STATUS_POLL_MS);
    const askAgain = (): void => void refresh();
    const permissions = browser.permissions;
    permissions?.onAdded?.addListener(askAgain);
    permissions?.onRemoved?.addListener(askAgain);
    const unsubscribeCatalog = subscribeHostCatalog(CATALOG_REFRESH_DEFAULT_HOST, askAgain, {
      includeBookkeeping: true,
    });
    return () => {
      mounted.current = false;
      clearInterval(timer);
      permissions?.onAdded?.removeListener(askAgain);
      permissions?.onRemoved?.removeListener(askAgain);
      unsubscribeCatalog();
    };
  }, [active, refresh]);

  return { status, refresh };
}

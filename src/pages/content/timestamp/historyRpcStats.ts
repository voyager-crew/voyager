/**
 * The MAIN-world history observer's running `batchexecute` totals, for the site
 * check's diagnostics (#1113): how many responses the page received, under which
 * rpcid names, and how many conversation-load responses were handed over. Names
 * only; anything that is not a short alphanumeric word is dropped.
 */
import { OBS_SRC } from './historyTimestamps';

const OBS_CMD = 'gv-history-observer-cmd';
const RPC_NAME = /^[A-Za-z0-9_]{1,24}$/;
const MAX_NAMES = 16;

export interface HistoryRpcStats {
  readonly responses: number;
  readonly captured: number;
  readonly rpcids: readonly (readonly [string, number])[];
}

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** The observer's `rpc-stats` payload, or null when it is not one. */
export function readHistoryRpcStats(payload: unknown): HistoryRpcStats | null {
  if (!payload || typeof payload !== 'object') return null;
  const { responses, captured, rpcids } = payload as Record<string, unknown>;
  const total = count(responses);
  const handed = count(captured);
  if (total === null || handed === null || !Array.isArray(rpcids)) return null;
  const names: [string, number][] = [];
  for (const entry of rpcids.slice(0, MAX_NAMES)) {
    if (!Array.isArray(entry)) continue;
    const [name, n] = entry as unknown[];
    const value = count(n);
    if (typeof name === 'string' && RPC_NAME.test(name) && value !== null)
      names.push([name, value]);
  }
  return { responses: total, captured: handed, rpcids: names };
}

let latest: HistoryRpcStats | null = null;

/** The latest totals the observer posted since `watchHistoryRpcStats` started, or null. */
export function latestHistoryRpcStats(): HistoryRpcStats | null {
  return latest;
}

/** Listen for the observer's totals and ask it for the current ones now. */
export function watchHistoryRpcStats(): () => void {
  const onMessage = (event: MessageEvent): void => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data as {
      source?: unknown;
      type?: unknown;
      payload?: unknown;
    } | null;
    if (!data || data.source !== OBS_SRC || data.type !== 'rpc-stats') return;
    const stats = readHistoryRpcStats(data.payload);
    if (stats) latest = stats;
  };
  window.addEventListener('message', onMessage);
  try {
    window.postMessage({ source: OBS_CMD, type: 'stats' }, window.location.origin);
  } catch {
    // Observer absent: the diagnostics report no totals.
  }
  return () => {
    window.removeEventListener('message', onMessage);
    latest = null;
  };
}

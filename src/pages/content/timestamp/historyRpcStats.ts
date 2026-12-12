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
  if (!('responses' in payload && 'captured' in payload && 'rpcids' in payload)) return null;
  const { responses, captured, rpcids } = payload;
  const total = count(responses);
  const handed = count(captured);
  if (total === null || handed === null || !Array.isArray(rpcids)) return null;
  const names: [string, number][] = [];
  for (const entry of rpcids.slice(0, MAX_NAMES)) {
    if (!Array.isArray(entry)) continue;
    const [name, n]: unknown[] = entry;
    const value = count(n);
    if (typeof name === 'string' && RPC_NAME.test(name) && value !== null)
      names.push([name, value]);
  }
  return { responses: total, captured: handed, rpcids: names };
}

/** How often the diagnostics asked the observer for totals, and how many asks got an answer. */
export interface HistoryRpcStatsExchange {
  readonly asked: number;
  readonly answered: number;
}

let current: object | null = null;
let latest: HistoryRpcStats | null = null;
let asked = 0;
let answered = 0;
let awaiting = false;

/** The latest totals the observer posted to the current watcher, or null. */
export function latestHistoryRpcStats(): HistoryRpcStats | null {
  return latest;
}

/** The current watcher's ask and answer counts; zero without one. */
export function historyRpcStatsExchange(): HistoryRpcStatsExchange {
  return { asked, answered };
}

/**
 * Ask the observer for its current totals. The answer arrives as a message, so
 * the read that asks still shows the totals from the previous answer.
 */
export function requestHistoryRpcStats(): void {
  if (!current) return;
  asked++;
  awaiting = true;
  try {
    window.postMessage({ source: OBS_CMD, type: 'stats' }, window.location.origin);
  } catch {
    // Observer absent: the diagnostics report no totals.
  }
}

/**
 * Listen for the observer's totals and ask it for the current ones now. A newer
 * watcher replaces this one; stopping a replaced watcher leaves the newer one's
 * totals alone.
 */
export function watchHistoryRpcStats(): () => void {
  const token = {};
  current = token;
  latest = null;
  asked = 0;
  answered = 0;
  awaiting = false;
  const onMessage = (event: MessageEvent): void => {
    if (current !== token) return;
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data: unknown = event.data;
    if (
      !data ||
      typeof data !== 'object' ||
      !('source' in data) ||
      data.source !== OBS_SRC ||
      !('type' in data) ||
      data.type !== 'rpc-stats' ||
      !('payload' in data)
    )
      return;
    const stats = readHistoryRpcStats(data.payload);
    if (!stats) return;
    latest = stats;
    if (awaiting) {
      awaiting = false;
      answered++;
    }
  };
  window.addEventListener('message', onMessage);
  requestHistoryRpcStats();
  return () => {
    window.removeEventListener('message', onMessage);
    if (current !== token) return;
    current = null;
    latest = null;
    asked = 0;
    answered = 0;
    awaiting = false;
  };
}

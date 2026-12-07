/**
 * Persistent state of the Local Bridge background (spec §3.1).
 */
import { StorageKeys } from '@/core/types/common';

import {
  type BridgeTabOwner,
  type BridgeTabRecord,
  type BridgeTaskRecord,
  type OutboxEntry,
  isNonEmptyText,
  parseList,
  parseOutbox,
  parseTabOwner,
  parseTabRecord,
  parseTaskRecord,
} from './bridgeTaskRecords';

export {
  type BridgeTabOwner,
  type BridgeTabRecord,
  type BridgeTaskBlob,
  type BridgeTaskPhase,
  type BridgeTaskRecord,
  type BridgeTaskState,
  type OutboxEntry,
  parseTabRecord,
  parseTaskRecord,
} from './bridgeTaskRecords';

export const BRIDGE_SESSION_KEYS = {
  lease: 'gvBridgePageLease',
  tasks: 'gvBridgeTasks',
  tabs: 'gvBridgeTabs',
  pairIntent: 'gvBridgePairIntent',
  seenTasks: 'gvBridgeSeenTasks',
  tabJobs: 'gvBridgeTabJobs',
} as const;

export interface StorageAreaLike {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

/** In-memory stand-in where `storage.session` is missing; state then lives as long as the worker. */
export function createMemoryArea(): StorageAreaLike {
  const values: Record<string, unknown> = {};
  return {
    async get(keys) {
      const names = typeof keys === 'string' ? [keys] : keys;
      return Object.fromEntries(names.filter((k) => k in values).map((k) => [k, values[k]]));
    },
    async set(items) {
      Object.assign(values, structuredClone(items));
    },
    async remove(keys) {
      for (const key of typeof keys === 'string' ? [keys] : keys) delete values[key];
    },
  };
}

/** Room for the results of every job side by side while the server is briefly away. */
export const OUTBOX_MAX_ENTRIES = 16;
export const OUTBOX_MAX_BYTES = 1024 * 1024;
const MAX_SEEN_TASKS = 64;
const MAX_TAB_JOBS = 64;

export interface BridgeTaskStore {
  listTasks(): Promise<BridgeTaskRecord[]>;
  getTask(taskId: string): Promise<BridgeTaskRecord | null>;
  setTask(record: BridgeTaskRecord): Promise<void>;
  updateTask(
    taskId: string,
    patch: Partial<Omit<BridgeTaskRecord, 'taskId'>>,
    when?: (current: BridgeTaskRecord) => boolean,
  ): Promise<BridgeTaskRecord | null>;
  clearTask(taskId: string): Promise<boolean>;
  finishTask(entry: OutboxEntry): Promise<{ stored: boolean } | null>;
  listTabs(): Promise<BridgeTabRecord[]>;
  getTab(tabId: number): Promise<BridgeTabRecord | null>;
  setTab(record: BridgeTabRecord, options?: { readonly parallel?: boolean }): Promise<void>;
  tabOwner(jobId: string): Promise<BridgeTabOwner | null>;
  listTabOwners(): Promise<BridgeTabOwner[]>;
  markParallel(jobId: string): Promise<void>;
  updateTab(tabId: number, patch: Partial<Omit<BridgeTabRecord, 'tabId'>>): Promise<void>;
  clearTab(tabId: number): Promise<boolean>;
  markSeen(taskId: string): Promise<boolean>;
  listOutbox(): Promise<readonly OutboxEntry[]>;
  pushOutbox(entry: OutboxEntry): Promise<boolean>;
  removeOutbox(taskId: string): Promise<void>;
  clearOutbox(): Promise<void>;
}

export function createBridgeTaskStore(areas: {
  readonly session: StorageAreaLike;
  readonly local: StorageAreaLike;
}): BridgeTaskStore {
  const { session, local } = areas;
  const K = BRIDGE_SESSION_KEYS;
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const run = chain.then(work, work);
    chain = run.catch(() => undefined);
    return run;
  };
  const read = async (area: StorageAreaLike, key: string): Promise<unknown> =>
    (await area.get(key))[key];
  const listTasks = async () => parseList(await read(session, K.tasks), parseTaskRecord);
  const listTabs = async () => parseList(await read(session, K.tabs), parseTabRecord);
  const listTabOwners = async () => parseList(await read(session, K.tabJobs), parseTabOwner);
  const writeOwners = async (owners: readonly BridgeTabOwner[]) => {
    const open = new Set((await listTabs()).map((tab) => tab.jobId));
    const closed = owners.filter((owner) => !open.has(owner.jobId));
    const forget = new Set(closed.slice(0, Math.max(0, closed.length - MAX_TAB_JOBS)));
    await session.set({ [K.tabJobs]: owners.filter((owner) => !forget.has(owner)) });
  };
  const writeTasks = (tasks: readonly BridgeTaskRecord[]) =>
    tasks.length === 0 ? session.remove(K.tasks) : session.set({ [K.tasks]: tasks });
  const writeTabs = (tabs: readonly BridgeTabRecord[]) =>
    tabs.length === 0 ? session.remove(K.tabs) : session.set({ [K.tabs]: tabs });
  const pushOutbox = async (entry: OutboxEntry): Promise<boolean> => {
    const entries = parseOutbox(await read(local, StorageKeys.BRIDGE_OUTBOX)).filter(
      (existing) => existing.taskId !== entry.taskId,
    );
    const next = [...entries, entry];
    if (next.length > OUTBOX_MAX_ENTRIES) return false;
    if (new TextEncoder().encode(JSON.stringify(next)).length > OUTBOX_MAX_BYTES) return false;
    await local.set({ [StorageKeys.BRIDGE_OUTBOX]: next });
    return true;
  };
  const removeTask = async (taskId: string): Promise<boolean> => {
    const tasks = await listTasks();
    const next = tasks.filter((task) => task.taskId !== taskId);
    if (next.length === tasks.length) return false;
    await writeTasks(next);
    return true;
  };

  return {
    listTasks,
    getTask: async (taskId) => (await listTasks()).find((task) => task.taskId === taskId) ?? null,
    setTask: (record) =>
      serial(async () => {
        const others = (await listTasks()).filter((task) => task.taskId !== record.taskId);
        await writeTasks([...others, record]);
      }),
    updateTask: (taskId, patch, when) =>
      serial(async () => {
        const tasks = await listTasks();
        const index = tasks.findIndex((task) => task.taskId === taskId);
        const current = tasks[index];
        if (!current) return null;
        if (when && !when(current)) return null;
        const next = { ...current, ...patch, taskId };
        await writeTasks(tasks.map((task, at) => (at === index ? next : task)));
        return next;
      }),
    clearTask: (taskId) => serial(() => removeTask(taskId)),
    finishTask: (entry) =>
      serial(async () => {
        if (!(await listTasks()).some((task) => task.taskId === entry.taskId)) return null;
        const stored = await pushOutbox(entry);
        await removeTask(entry.taskId);
        return { stored };
      }),
    listTabs,
    getTab: async (tabId) => (await listTabs()).find((tab) => tab.tabId === tabId) ?? null,
    setTab: (record, options) =>
      serial(async () => {
        const tabs = await listTabs();
        if (tabs.some((tab) => tab.tabId === record.tabId)) {
          await writeTabs(tabs.map((tab) => (tab.tabId === record.tabId ? record : tab)));
          return;
        }
        await writeTabs([...tabs, record]);
        const owners = await listTabOwners();
        const before = owners.find((owner) => owner.jobId === record.jobId);
        const parallel = before?.parallel === true || options?.parallel === true;
        const owner: BridgeTabOwner = {
          jobId: record.jobId,
          tabId: record.tabId,
          ...(parallel ? { parallel: true } : {}),
        };
        await writeOwners([...owners.filter((entry) => entry.jobId !== record.jobId), owner]);
      }),
    tabOwner: async (jobId) =>
      (await listTabOwners()).find((owner) => owner.jobId === jobId) ?? null,
    listTabOwners,
    markParallel: (jobId) =>
      serial(async () => {
        const owners = await listTabOwners();
        if (!owners.some((owner) => owner.jobId === jobId && !owner.parallel)) return;
        await session.set({
          [K.tabJobs]: owners.map((owner) =>
            owner.jobId === jobId ? { ...owner, parallel: true } : owner,
          ),
        });
      }),
    updateTab: (tabId, patch) =>
      serial(async () => {
        const tabs = await listTabs();
        const index = tabs.findIndex((tab) => tab.tabId === tabId);
        const current = tabs[index];
        if (!current) return;
        const next = { ...current, ...patch, tabId };
        await writeTabs(tabs.map((tab, at) => (at === index ? next : tab)));
      }),
    clearTab: (tabId) =>
      serial(async () => {
        const tabs = await listTabs();
        const next = tabs.filter((tab) => tab.tabId !== tabId);
        if (next.length === tabs.length) return false;
        await writeTabs(next);
        return true;
      }),
    markSeen: (taskId) =>
      serial(async () => {
        const raw = await read(session, K.seenTasks);
        const seen = Array.isArray(raw) ? raw.filter(isNonEmptyText) : [];
        if (seen.includes(taskId)) return false;
        await session.set({ [K.seenTasks]: [...seen, taskId].slice(-MAX_SEEN_TASKS) });
        return true;
      }),
    listOutbox: async () => parseOutbox(await read(local, StorageKeys.BRIDGE_OUTBOX)),
    pushOutbox: (entry) => serial(() => pushOutbox(entry)),
    removeOutbox: (taskId) =>
      serial(async () => {
        const entries = parseOutbox(await read(local, StorageKeys.BRIDGE_OUTBOX));
        const next = entries.filter((entry) => entry.taskId !== taskId);
        if (next.length === entries.length) return;
        if (next.length === 0) await local.remove(StorageKeys.BRIDGE_OUTBOX);
        else await local.set({ [StorageKeys.BRIDGE_OUTBOX]: next });
      }),
    clearOutbox: () => serial(() => local.remove(StorageKeys.BRIDGE_OUTBOX)),
  };
}

/**
 * Task dispatch (spec §2.2 delivery, §3.1, §3.2).
 */
import { logger } from '@/core/services/LoggerService';
import {
  type BridgeError,
  type ConversationReadyResult,
  type ErrorCode,
  type InflightState,
  MAX_INFLIGHT_TASKS,
  type ValidatedBridgeTask,
} from '@/features/bridge/protocol';
import { taskNeedsLease } from '@/features/bridge/runtimeMessages';

import { resolveBridgeSite } from './bridgeSites';
import { senderIsHolder } from './bridgeTabs';
import { createTaskIntake } from './bridgeTaskIntake';
import type { BridgeTaskRecord } from './bridgeTaskStore';
import { createConversationTasks } from './conversationTasks';
import {
  fail,
  holderOf,
  isRecord,
  normalizeOutcome,
  notCancelling,
  runsReady,
} from './dispatchOutcome';
import {
  type BridgeDispatcher,
  DEFAULT_DISPATCHER_CONFIG,
  type DispatchContext,
  type DispatcherConfig,
  type DispatcherDeps,
} from './dispatcherConfig';
import { jobTab } from './jobTabs';
import { createTaskSettlement } from './taskSettlement';

export {
  type BridgeDispatcher,
  type ContentDone,
  type ContentReport,
  DEFAULT_DISPATCHER_CONFIG,
  type DispatcherConfig,
  type DispatcherDeps,
  MAX_BRIDGE_TASKS,
  SUPPORTED_BRIDGE_OPS,
} from './dispatcherConfig';
export { cancelReason } from './dispatchOutcome';

interface Stop {
  readonly record: BridgeTaskRecord;
  readonly code: ErrorCode;
  readonly message: string;
}

export function createBridgeDispatcher(deps: DispatcherDeps): BridgeDispatcher {
  const now = deps.now ?? (() => Date.now());
  const config: DispatcherConfig = { ...DEFAULT_DISPATCHER_CONFIG, ...deps.config };
  const { store, lease, tabs, client } = deps;

  const context: DispatchContext = { deps, config, now };
  const capacity = async (): Promise<number> =>
    Math.min(config.maxTasks, Math.max(1, (await deps.parallelJobs?.()) ?? 1));
  const settle = createTaskSettlement(context);
  const { ownConnection, deliver, finish, abortInPage, confirmStop } = settle;
  const { leaseAfterLeftRestore } = settle;
  const { concludeClose, endLost, startOp } = settle;

  const scheduleTick = (delayMs: number): void => {
    if (delayMs > 5 * 60_000) return;
    setTimeout(() => void tick().catch(() => undefined), Math.max(0, delayMs) + 50);
  };

  const conversations = createConversationTasks(context, settle, scheduleTick);
  const { restoreLeftMode, openConversation, startReady, closeConversation } = conversations;
  const { noteMode, openResult } = conversations;

  const cancel = async (taskId: string, code: ErrorCode): Promise<void> => {
    const marked =
      (await store.updateTask(taskId, { cancelling: code }, notCancelling)) ??
      (await store.getTask(taskId));
    if (!marked?.cancelling) return;
    await confirmStop(marked, marked.cancelling);
    await restoreLeftMode(marked);
  };

  const dispatchToContent = async (task: ValidatedBridgeTask, record: BridgeTaskRecord) => {
    const paramSite = 'site' in task.params ? task.params.site : undefined;
    const got = await jobTab(store, task.jobId, (await capacity()) === 1, paramSite);
    if ('refused' in got) return finish(task.taskId, got.refused, { releaseLease: false });
    const { tab } = got;
    const holder = holderOf(tab);
    if (!holder) {
      return finish(task.taskId, fail('document-lost', 'The bridge tab has not loaded yet.'), {
        releaseLease: false,
      });
    }
    const targetSite = resolveBridgeSite(paramSite ?? tab.site ?? record.site);
    const leased = taskNeedsLease(task.op, task.params);
    let leaseId: string | undefined;
    let deadline = record.deadline;
    if (leased) {
      const gotLease = await leaseAfterLeftRestore(task.taskId, task.op, holder, record.deadline);
      if ('refused' in gotLease) {
        return finish(task.taskId, gotLease.refused, { releaseLease: false });
      }
      leaseId = gotLease.lease.leaseId;
      deadline = Math.min(deadline, gotLease.lease.deadline);
    }
    const releaseOwn = async () => {
      if (leaseId) await lease.release(leaseId);
    };
    const denied = await deps.policy.checkOp(task.op, targetSite);
    if (denied) {
      await releaseOwn();
      return finish(task.taskId, fail(denied.code, denied.message), { releaseLease: false });
    }
    const running = await store.updateTask(
      task.taskId,
      {
        state: 'running',
        site: targetSite,
        ...holder,
        ...(leaseId ? { leaseId } : {}),
        lastProgressAt: now(),
      },
      notCancelling,
    );
    if (!running) return releaseOwn();
    await startOp(running, holder, task, { ...(leaseId ? { leaseId } : {}), deadline });
    scheduleTick(running.deadline + config.deadlineGraceMs - now());
  };

  const watch = async (record: BridgeTaskRecord): Promise<void> => {
    if (record.cancelling) {
      await confirmStop(record, record.cancelling);
      return restoreLeftMode(record);
    }
    const t = now();
    const grace = record.phase === 'awaiting-hello' ? 0 : config.deadlineGraceMs;
    if (t > record.deadline + grace) {
      abortInPage(record, 'timeout');
      if (record.op === 'conversation.close' && record.tabId !== undefined) {
        return concludeClose(record.taskId, record.tabId, false);
      }
      await finish(record.taskId, fail('timeout', `${record.op} did not finish in time.`), {
        releaseLease: false,
      });
      return restoreLeftMode(record);
    }
    if (record.tabId !== undefined && !(await tabs.exists(record.tabId))) {
      await deps.lease.releaseForTab(record.tabId);
      return endLost(record, fail('tab-closed', 'The bridge tab was closed.'), false);
    }
    const holder = holderOf(record);
    if (record.state !== 'running' || !holder || t - record.lastProgressAt < config.silenceProbeMs)
      return;
    if (await tabs.isFrozen(holder.tabId)) {
      logger.info('Local bridge task held', { taskId: record.taskId, reason: 'tab-frozen' });
      return;
    }
    try {
      await tabs.send(holder, {
        type: 'gv.bridge.lease.probe',
        leaseId: record.leaseId ?? record.taskId,
      });
      await store.updateTask(record.taskId, { lastProgressAt: t });
    } catch {
      await endLost(record, fail('document-lost', 'The bridge tab lost its page.'), true);
    }
  };

  const tick = async (): Promise<void> => {
    await deps.ready();
    for (const record of await store.listTasks()) await watch(record);
  };

  const stopEach = async (stops: readonly Stop[]): Promise<void> => {
    for (const { record, code } of stops) {
      const marked = await store.updateTask(record.taskId, { cancelling: code }, notCancelling);
      abortInPage(marked ?? record, code);
    }
    for (const { record, code, message } of stops) {
      await finish(record.taskId, fail(code, message), { releaseLease: false });
    }
  };

  const stopAll = async (code: ErrorCode, message: string) =>
    stopEach((await store.listTasks()).map((record) => ({ record, code, message })));

  const intake = createTaskIntake(context, settle, capacity, {
    openConversation,
    closeConversation,
    dispatchToContent,
  });

  return {
    onTask: async (task, from) => {
      await intake(task, from);
    },

    onAbort: async (taskId, reason, from) => {
      await deps.ready();
      const record = await store.getTask(taskId);
      if (from && record && record.serverId !== from.serverId) return;
      await cancel(taskId, reason);
    },

    onHello: async (sender, docNonce) => {
      await deps.ready();
      const accepted = await tabs.acceptHello(sender, docNonce);
      if (!accepted) return false;
      const { tabId } = accepted.current;
      const record = (await store.listTasks()).find((task) => task.tabId === tabId);
      if (!record) return true;
      if (record.op === 'conversation.open' && record.phase === 'awaiting-hello') {
        await startReady(record.taskId, {
          tabId: accepted.current.tabId,
          docNonce,
          ...(accepted.current.documentId ? { documentId: accepted.current.documentId } : {}),
        });
      } else if (record.docNonce && record.docNonce !== docNonce) {
        await endLost(record, fail('document-lost', 'The bridge tab navigated away.'), false);
      }
      return true;
    },

    onProgress: async (sender, message) => {
      await deps.ready();
      const record = await store.getTask(message.taskId);
      if (!record) return false;
      if (!senderIsHolder(sender, message.docNonce, record, resolveBridgeSite(record.site))) {
        return false;
      }
      const seq = record.progressSeq + 1;
      await store.updateTask(record.taskId, { lastProgressAt: now(), progressSeq: seq });
      const connection = await ownConnection(record.serverId);
      if (connection && isRecord(message.progress)) {
        await client.progress(connection, record.taskId, seq, message.progress);
      }
      return true;
    },

    onDone: async (sender, message) => {
      await deps.ready();
      const record = await store.getTask(message.taskId);
      if (
        !record ||
        !senderIsHolder(sender, message.docNonce, record, resolveBridgeSite(record.site))
      ) {
        const held = await lease.current();
        if (held && held.taskId === message.taskId) {
          const heldTab = await store.getTab(held.tabId);
          if (senderIsHolder(sender, message.docNonce, held, resolveBridgeSite(heldTab?.site))) {
            await lease.release(held.leaseId);
          }
        }
        return false;
      }
      const outcome = normalizeOutcome(
        runsReady(record.op) ? 'conversation.ready' : record.op,
        message.outcome,
      );
      if (record.op === 'conversation.close' && record.tabId !== undefined) {
        const tab = await store.getTab(record.tabId);
        const restored =
          outcome.ok && (outcome.data as ConversationReadyResult).mode === tab?.restoreMode;
        if (record.leaseId) await lease.release(record.leaseId);
        await concludeClose(record.taskId, record.tabId, restored);
        return true;
      }
      if (runsReady(record.op) && outcome.ok && record.tabId !== undefined) {
        await noteMode(record.tabId, outcome.data as ConversationReadyResult);
      }
      const isOpen = record.op === 'conversation.open';
      await finish(record.taskId, isOpen ? openResult(record, outcome) : outcome, {
        releaseLease: true,
      });
      return true;
    },

    onTabRemoved: async (tabId) => {
      await deps.ready();
      await lease.releaseForTab(tabId);
      await store.clearTab(tabId);
      const record = (await store.listTasks()).find((task) => task.tabId === tabId);
      if (!record) return;
      if (record.op === 'conversation.close') {
        if (record.phase === 'restoring-mode') await concludeClose(record.taskId, tabId, false);
        return;
      }
      await endLost(record, fail('tab-closed', 'The bridge tab was closed.'), false);
    },

    stopAll,

    recheckPolicy: async () => {
      await deps.ready();
      const stops: Stop[] = [];
      for (const record of await store.listTasks()) {
        const denied = await deps.policy.checkOp(record.op, resolveBridgeSite(record.site));
        if (denied) stops.push({ record, ...denied });
      }
      await stopEach(stops);
    },

    tick,

    inflight: async () => {
      const records = await store.listTasks();
      const outbox = await store.listOutbox();
      const serverId = (await deps.connection())?.serverId;
      if (serverId === undefined) return [];
      const list: { taskId: string; state: InflightState }[] = records
        .filter((record) => record.serverId === serverId)
        .map((record) => ({ taskId: record.taskId, state: record.state }));
      for (const entry of outbox) {
        if (entry.serverId !== serverId || list.some((item) => item.taskId === entry.taskId))
          continue;
        list.push({ taskId: entry.taskId, state: 'running' });
      }
      return list.slice(0, MAX_INFLIGHT_TASKS);
    },

    drainOutbox: async () => {
      if (!(await deps.connection())) return false;
      for (const entry of await store.listOutbox()) {
        if (!(await deliver(entry.taskId, entry.result, entry.serverId))) return false;
      }
      return true;
    },

    tasks: () => store.listTasks(),

    capacity,
  };
}

export type { BridgeError };

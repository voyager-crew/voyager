/**
 * Task intake & target-site resolution for `bridgeDispatcher.ts`.
 */
import {
  type BridgeSite,
  type ValidatedBridgeTask,
  supportsOpVersion,
} from '@/features/bridge/protocol';

import type { PairedConnection } from './bridgeClient';
import { DEFAULT_BRIDGE_SITE, bridgeSiteForHost, resolveBridgeSite } from './bridgeSites';
import type { BridgeTaskRecord, BridgeTaskStore } from './bridgeTaskStore';
import { fail } from './dispatchOutcome';
import type { DispatchContext } from './dispatcherConfig';
import { ownTab } from './jobTabs';
import type { TaskSettlement } from './taskSettlement';

export async function resolveTaskSite(
  store: BridgeTaskStore,
  task: ValidatedBridgeTask,
): Promise<BridgeSite> {
  if ('site' in task.params && task.params.site) return task.params.site;
  if (task.op === 'catalog.refresh' && task.params.host) {
    return bridgeSiteForHost(task.params.host) ?? DEFAULT_BRIDGE_SITE;
  }
  if (task.op === 'conversation.close') {
    const tab = await store.getTab(task.params.tabId);
    return resolveBridgeSite(tab?.site);
  }
  const owned = await ownTab(store, task.jobId);
  if (owned?.site) return owned.site;
  const tabs = await store.listTabs();
  const newest = tabs.reduce<(typeof tabs)[number] | null>(
    (best, tab) => (best && best.openedAt > tab.openedAt ? best : tab),
    null,
  );
  return resolveBridgeSite(newest?.site);
}

export interface TaskIntakeHandlers {
  readonly openConversation: (
    task: Extract<ValidatedBridgeTask, { op: 'conversation.open' }>,
    parallel: boolean,
  ) => Promise<unknown>;
  readonly closeConversation: (
    task: Extract<ValidatedBridgeTask, { op: 'conversation.close' }>,
  ) => Promise<unknown>;
  readonly dispatchToContent: (
    task: ValidatedBridgeTask,
    record: BridgeTaskRecord,
  ) => Promise<unknown>;
}

export function createTaskIntake(
  { deps, config, now }: DispatchContext,
  settle: TaskSettlement,
  capacity: () => Promise<number>,
  handlers: TaskIntakeHandlers,
) {
  const { store, client } = deps;
  const { finish, refuse } = settle;
  let lastJobId: string | null = null;

  return async (task: ValidatedBridgeTask, from?: PairedConnection): Promise<unknown> => {
    await deps.ready();
    const current = await store.getTask(task.taskId);
    const paired = await deps.connection();
    const connection = from ?? paired;
    if (!connection || !paired) return;
    if (connection.serverId !== paired.serverId || connection.token !== paired.token) return;
    const { serverId } = connection;
    if (current) {
      if (current.serverId === serverId) await client.ack(connection, task.taskId);
      return;
    }
    if (!(await store.markSeen(task.taskId))) return;
    const running = await store.listTasks();
    if (running.some((other) => other.jobId === task.jobId)) {
      return refuse(task.taskId, fail('busy', 'This job already has a task running.'), serverId);
    }
    const ongoing =
      (await store.tabOwner(task.jobId))?.parallel === true &&
      (await store.listTabs()).some((tab) => tab.jobId === task.jobId);
    const maxTasks = ongoing ? config.maxTasks : await capacity();
    if (running.length >= maxTasks) {
      return refuse(
        task.taskId,
        fail('busy', `${running.length} of ${maxTasks} tasks are running already.`, { maxTasks }),
        serverId,
      );
    }
    if (maxTasks > 1) await store.markParallel(task.jobId);
    if (!config.supportedOps.has(task.op) || !supportsOpVersion(task.op, task.opVersion)) {
      return refuse(
        task.taskId,
        fail('unsupported-op', `${task.op} v${task.opVersion} is not supported.`),
        serverId,
      );
    }
    const site = await resolveTaskSite(store, task);
    const startedAt = now();
    const record: BridgeTaskRecord = {
      taskId: task.taskId,
      jobId: task.jobId,
      op: task.op,
      state: 'acked',
      startedAt,
      deadline: startedAt + task.deadlineMs,
      lastProgressAt: startedAt,
      progressSeq: 0,
      site,
      serverId,
      ...(task.op === 'composer.attach'
        ? { blobs: task.params.blobs.map(({ blobId, size }) => ({ blobId, size })) }
        : task.op === 'project.upload'
          ? { blobs: [{ blobId: task.params.blob.blobId, size: task.params.blob.size }] }
          : {}),
    };
    await store.setTask(record);
    const ack = await client.ack(connection, task.taskId);
    if (!ack.ok) {
      return finish(
        task.taskId,
        fail(ack.error.code, `voyager serve did not confirm the task: ${ack.error.message}`),
        { releaseLease: false },
      );
    }
    if (task.jobId !== lastJobId && task.op !== 'catalog.refresh') {
      lastJobId = task.jobId;
      if (deps.policy.refreshSiteIfOld) await deps.policy.refreshSiteIfOld(site);
      else await deps.policy.refreshIfOld();
    }
    const denied = await deps.policy.checkOp(task.op, site);
    if (denied) {
      return finish(task.taskId, fail(denied.code, denied.message), { releaseLease: false });
    }
    if (task.op === 'catalog.refresh') {
      const refreshed = deps.refreshCatalog
        ? await deps.refreshCatalog(task.params)
        : fail('unsupported-op', 'This build cannot refresh the catalog.');
      return finish(task.taskId, refreshed, { releaseLease: false });
    }
    if (task.op === 'conversation.open') return handlers.openConversation(task, maxTasks > 1);
    if (task.op === 'conversation.close') return handlers.closeConversation(task);
    return handlers.dispatchToContent(task, record);
  };
}

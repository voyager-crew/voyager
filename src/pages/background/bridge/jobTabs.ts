/**
 * Which tab a job's op runs in (spec §3.1).
 */
import type { BridgeSite, TaskResultRequest } from '@/features/bridge/protocol';

import { resolveBridgeSite } from './bridgeSites';
import type { BridgeTabRecord, BridgeTaskStore } from './bridgeTaskStore';
import { fail } from './dispatchOutcome';

export type JobTab = { readonly tab: BridgeTabRecord } | { readonly refused: TaskResultRequest };

/** The tab `jobId`'s latest open created, while it is still recorded. */
export async function ownTab(
  store: BridgeTaskStore,
  jobId: string,
): Promise<BridgeTabRecord | null> {
  const owner = await store.tabOwner(jobId);
  if (!owner) return null;
  return (await store.listTabs()).find((tab) => tab.tabId === owner.tabId) ?? null;
}

/**
 * Resolve the target tab for `jobId`. When `site` is provided (for `project.*` ops),
 * an owned tab on another site is refused, and a borrowed tab must belong to `site`.
 */
export async function jobTab(
  store: BridgeTaskStore,
  jobId: string,
  oneAtATime: boolean,
  site?: BridgeSite,
): Promise<JobTab> {
  const closed = { refused: fail('tab-closed', 'No bridge tab is open.') };
  if (await store.tabOwner(jobId)) {
    const own = await ownTab(store, jobId);
    if (!own) return closed;
    if (site && resolveBridgeSite(own.site) !== site) {
      return { refused: fail('bad-request', 'The open bridge tab belongs to a different site.') };
    }
    return { tab: own };
  }
  const tabs = await store.listTabs();
  const matchingTabs = site ? tabs.filter((tab) => resolveBridgeSite(tab.site) === site) : tabs;
  if (matchingTabs.length === 0) return closed;
  const owners = await store.listTabOwners();
  const besideOthers = owners.some(
    (owner) => owner.parallel && tabs.some((tab) => tab.jobId === owner.jobId),
  );
  const working = new Set((await store.listTasks()).map((task) => task.jobId));
  const free = matchingTabs.filter((tab) => !working.has(tab.jobId));
  const newest = free.reduce<BridgeTabRecord | null>(
    (best, tab) => (best && best.openedAt > tab.openedAt ? best : tab),
    null,
  );
  if (!oneAtATime || besideOthers || !newest) {
    return {
      refused: fail(
        'busy',
        'Every bridge tab belongs to a job that may still be running; close the tabs jobs left open.',
      ),
    };
  }
  return { tab: newest };
}

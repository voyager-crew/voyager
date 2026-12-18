import { expect, vi } from 'vitest';

import { getDocNonce } from '@/features/bridge/page/docIdentity';
import { timerDefer } from '@/features/bridge/page/wake';
import type { OpName } from '@/features/bridge/protocol';
import type {
  BridgeGrant,
  BridgeOpOutcome,
  BridgeOpStartAck,
} from '@/features/bridge/runtimeMessages';

import {
  type BridgeRuntime,
  type SiteBridgeConfig,
  createGoogleAiBridgeRuntime,
} from '../shared/runtime';

export class FakeDataTransfer {
  private readonly list: File[] = [];
  readonly items = { add: (file: File) => this.list.push(file) };
  get files(): File[] {
    return [...this.list];
  }
}

export function bindFileInputFiles(input: HTMLInputElement): void {
  let stored: File[] = [];
  Object.defineProperty(input, 'files', {
    configurable: true,
    get: () => stored,
    set: (value: File[]) => {
      stored = Array.from(value ?? []);
    },
  });
}

const realSetTimeout = globalThis.setTimeout;

export async function untilSettled(done: () => boolean, stepMs = 50): Promise<void> {
  for (let round = 0; round < 200 && !done(); round += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(stepMs);
    if (done()) return;
    // Allow non-timer async work (e.g. WebCrypto sha256Hex on busy CI runners)
    // to complete on the real event loop instead of exhausting fake ticks in <1ms.
    await new Promise<void>((resolve) => realSetTimeout(resolve, 1));
  }
  // Running out of rounds is a failure here, not a silent return to a later, misleading check.
  expect(done()).toBe(true);
}

export interface SiteHarness {
  readonly runtime: BridgeRuntime;
  readonly sent: Record<string, unknown>[];
  start(op: OpName, params: unknown, grant?: Partial<BridgeGrant>): BridgeOpStartAck;
  readonly taskId: string;
  outcome(taskId?: string): BridgeOpOutcome | undefined;
}

let nextTask = 0;

export function createSiteHarness(
  config: SiteBridgeConfig,
  reply: (message: Record<string, unknown>) => unknown = () => undefined,
): SiteHarness {
  const sent: Record<string, unknown>[] = [];
  const runtime = createGoogleAiBridgeRuntime(config, {
    send: async (message) => {
      sent.push(message);
      return reply(message);
    },
    listen: false,
    defer: timerDefer,
  });
  runtime.attach(null);
  let taskId = '';
  return {
    runtime,
    sent,
    get taskId() {
      return taskId;
    },
    start(op, params, grant = {}) {
      nextTask += 1;
      taskId = `${config.siteLabel.toLowerCase().replace(/\s+/g, '-')}-task-${nextTask}`;
      return runtime.handleOpStart(
        {
          taskId,
          jobId: 'job-1',
          op,
          opVersion: 1,
          params,
          deadlineMs: 30_000,
          issuedAt: Date.now(),
        },
        { docNonce: getDocNonce(), deadline: Date.now() + 30_000, leaseId: 'lease-1', ...grant },
      );
    },
    outcome(id = taskId) {
      const done = sent.find((m) => m.type === 'gv.bridge.op.done' && m.taskId === id);
      return done?.outcome as BridgeOpOutcome | undefined;
    },
  };
}

export function errorCode(outcome: BridgeOpOutcome | undefined): string | undefined {
  return outcome && !outcome.ok ? outcome.error.code : undefined;
}

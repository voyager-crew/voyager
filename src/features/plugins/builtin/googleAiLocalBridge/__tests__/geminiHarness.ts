import type { OpName } from '@/features/bridge/protocol';
import type {
  BridgeGrant,
  BridgeOpOutcome,
  BridgeOpStartAck,
} from '@/features/bridge/runtimeMessages';
import { geminiAdapter } from '@/features/plugins/sites/adapters/gemini';

import { getDocNonce } from '../../chatgptLocalBridge/docIdentity';
import { timerDefer } from '../../chatgptLocalBridge/wake';
import { GEMINI_BRIDGE_CONFIG } from '../gemini';
import { type BridgeRuntime, createGoogleAiBridgeRuntime } from '../shared/runtime';

export interface GeminiHarness {
  readonly runtime: BridgeRuntime;
  readonly sent: Record<string, unknown>[];
  start(op: OpName, params: unknown, grant?: Partial<BridgeGrant>): BridgeOpStartAck;
  readonly taskId: string;
  outcome(taskId?: string): BridgeOpOutcome | undefined;
  progress(taskId?: string): Record<string, unknown>[];
}

let nextTask = 0;

export function createGeminiHarness(
  reply: (message: Record<string, unknown>) => unknown = () => undefined,
): GeminiHarness {
  const sent: Record<string, unknown>[] = [];
  const runtime = createGoogleAiBridgeRuntime(GEMINI_BRIDGE_CONFIG, {
    send: async (message) => {
      sent.push(message);
      return reply(message);
    },
    listen: false,
    defer: timerDefer,
  });
  runtime.attach(geminiAdapter);
  let taskId = '';
  return {
    runtime,
    sent,
    get taskId() {
      return taskId;
    },
    start(op, params, grant = {}) {
      nextTask += 1;
      taskId = `gem-task-${nextTask}`;
      return runtime.handleOpStart(
        {
          taskId,
          jobId: 'gem-job-1',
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
    progress(id = taskId) {
      return sent
        .filter((m) => m.type === 'gv.bridge.op.progress' && m.taskId === id)
        .map((m) => m.progress as Record<string, unknown>);
    },
  };
}

export function errorCode(outcome: BridgeOpOutcome | undefined): string | undefined {
  return outcome && !outcome.ok ? outcome.error.code : undefined;
}

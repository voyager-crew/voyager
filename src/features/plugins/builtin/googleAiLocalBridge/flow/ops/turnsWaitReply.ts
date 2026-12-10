/**
 * `turns.waitReply` (passive) for Google Flow (`flow.google.com`):
 * watches the asset grid until new generated asset cards appear and all
 * generation progress/spinner indicators clear and stabilize.
 */
import {
  type TurnsWaitReplyParams,
  type TurnsWaitReplyResult,
  WAIT_REPLY_DEFAULT_STABLE_MS,
  WAIT_REPLY_DEFAULT_STALL_MS,
  WAIT_REPLY_DEFAULT_TIMEOUT_MS,
  type WaitReplyProgress,
} from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { PROGRESS_EVERY_MS } from '../../shared/siteHelpers';
import {
  flowAssetContainer,
  flowBatch,
  hasFlowGeneratingBusy,
  readFlowGeneratedMedia,
  readFlowProjectId,
} from '../pageReaders';

const CYCLE_MS = 500;
const ERROR_RE = /something went wrong|unable to generate|generation failed|出错|无法生成|违反/i;

function parseBaseline(afterUserTurnKey: string): number {
  const m = /^flow-batch-(\d+)$/.exec(afterUserTurnKey);
  return m ? Number(m[1]) : 0;
}

function findFlowError(): string | null {
  for (const el of queryAll<HTMLElement>(
    flowAssetContainer(),
    '[role="alert"], .error-message, .generation-error',
  )) {
    if (!isRendered(el)) continue;
    const text = normalizeForCompare(el.textContent ?? '');
    if (text && ERROR_RE.test(text)) return text;
  }
  return null;
}

export async function runFlowTurnsWaitReply(
  { ctx }: SiteOpContext,
  params: TurnsWaitReplyParams,
): Promise<TurnsWaitReplyResult> {
  const startedAt = ctx.now();
  const timeoutMs = params.timeoutMs ?? WAIT_REPLY_DEFAULT_TIMEOUT_MS;
  const stableMs = params.stableMs ?? WAIT_REPLY_DEFAULT_STABLE_MS;
  const stallMs = params.stallMs ?? WAIT_REPLY_DEFAULT_STALL_MS;
  const baseline = parseBaseline(params.afterUserTurnKey);

  const onRoute = (): boolean => readFlowProjectId() === params.conversationId;
  if (!onRoute()) {
    ctx.fail('unverified', 'The Flow tab shows another project.', {
      expected: params.conversationId,
      actual: readFlowProjectId(),
    });
  }

  let signature = '';
  let changedAt = startedAt;
  let lastProgressAt = startedAt;
  let activeAt = startedAt;
  let sawBusy = false;

  const look = (): { readonly result: TurnsWaitReplyResult } | null => {
    const now = ctx.now();
    if (!onRoute()) {
      ctx.fail('cancelled', 'The tab left the Flow project.', { reason: 'route-changed' });
    }
    const err = findFlowError();
    if (err) {
      ctx.fail('reply-failed', 'Google Flow failed to generate assets.', { errorText: err });
    }

    const busy = hasFlowGeneratingBusy();
    sawBusy ||= busy;
    const media = readFlowGeneratedMedia();
    const generated = flowBatch(media, baseline);
    const nextSig = generated.map((m) => `${m.kind}:${m.src}`).join('|');
    if (nextSig !== signature) {
      signature = nextSig;
      changedAt = now;
    }
    if (nextSig !== signature || busy) activeAt = now;
    if (busy) activeAt = now;

    if (generated.length > 0 && !busy && now - changedAt >= stableMs) {
      return {
        result: {
          assistantTurnKey: `flow-gen-${baseline}-${media.length}`,
          status: 'complete',
          elapsedMs: now - startedAt,
          evidence: {
            sawBusy,
            assetCount: generated.length,
            stableForMs: now - changedAt,
          },
        },
      };
    }

    const phase: WaitReplyProgress['phase'] =
      generated.length === 0 ? 'thinking' : busy ? 'streaming' : 'finalizing';
    if (now - lastProgressAt >= PROGRESS_EVERY_MS) {
      lastProgressAt = now;
      ctx.progress({ phase, textLength: generated.length, elapsedMs: now - startedAt });
    }
    if (now - activeAt >= stallMs) {
      ctx.fail('reply-stalled', 'Google Flow showed no generation activity for too long.', {
        phase,
        stalledForMs: now - activeAt,
      });
    }
    if (now - startedAt >= timeoutMs) {
      ctx.fail('timeout', 'Google Flow generation did not finish in time.', { phase });
    }
    return null;
  };

  for (;;) {
    const now = ctx.now();
    const stableAt = changedAt + stableMs;
    const dueAt = Math.min(
      lastProgressAt + PROGRESS_EVERY_MS,
      activeAt + stallMs,
      startedAt + timeoutMs,
      stableAt > now ? stableAt : Number.POSITIVE_INFINITY,
    );
    const found = await ctx.waitFor(look, {
      timeoutMs: Math.max(0, dueAt - now),
      minGapMs: CYCLE_MS,
      recheckMs: CYCLE_MS,
    });
    if (found) return found.result;
  }
}

/**
 * `turns.waitReply` (passive) for Flow Music (`www.flowmusic.app`):
 * waits for Lyria track generation / assistant reply + `<audio>` elements or
 * stem download controls to finish and stabilize.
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
  flowMusicRouteMatches,
  hasFlowMusicBusy,
  readAudioElements,
  readAudioSrc,
  readFlowMusicAssistantTurns,
  readFlowMusicUserTurns,
  readTurnKey,
} from '../pageReaders';

const CYCLE_MS = 500;
const ERROR_RE = /something went wrong|unable to generate|generation failed|出错|无法生成/i;

function findTurnAfter(afterUserTurnKey: string): {
  turn: HTMLElement | null;
  turnIndex: number;
  audioBaseline: number;
} {
  const batchMatch = /^fm-batch-(\d+)-(\d+)$/.exec(afterUserTurnKey);
  if (batchMatch) {
    const assistants = readFlowMusicAssistantTurns();
    const idx = assistants.length > Number(batchMatch[1]) ? assistants.length - 1 : -1;
    return {
      turn: idx >= 0 ? assistants[idx] : null,
      turnIndex: idx,
      audioBaseline: Number(batchMatch[2]),
    };
  }
  const users = readFlowMusicUserTurns();
  const userIdx = users.findIndex((u, i) => readTurnKey(u, 'fm-user', i) === afterUserTurnKey);
  const assistants = readFlowMusicAssistantTurns();
  if (userIdx >= 0) {
    const userEl = users[userIdx];
    const nextUser = users[userIdx + 1] ?? null;
    const idx = assistants.findIndex(
      (a) =>
        Boolean(userEl.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (!nextUser ||
          Boolean(a.compareDocumentPosition(nextUser) & Node.DOCUMENT_POSITION_FOLLOWING)),
    );
    return {
      turn: idx >= 0 ? assistants[idx] : null,
      turnIndex: idx,
      audioBaseline: 0,
    };
  }
  const lastIdx = assistants.length - 1;
  return {
    turn: lastIdx >= 0 ? assistants[lastIdx] : null,
    turnIndex: lastIdx,
    audioBaseline: 0,
  };
}

function findFlowMusicError(): string | null {
  for (const el of queryAll<HTMLElement>(document, '[role="alert"], .error-message')) {
    if (!isRendered(el)) continue;
    const text = normalizeForCompare(el.textContent ?? '');
    if (text && ERROR_RE.test(text)) return text;
  }
  return null;
}

export async function runFlowMusicTurnsWaitReply(
  { ctx }: SiteOpContext,
  params: TurnsWaitReplyParams,
): Promise<TurnsWaitReplyResult> {
  const startedAt = ctx.now();
  const timeoutMs = params.timeoutMs ?? WAIT_REPLY_DEFAULT_TIMEOUT_MS;
  const stableMs = params.stableMs ?? WAIT_REPLY_DEFAULT_STABLE_MS;
  const stallMs = params.stallMs ?? WAIT_REPLY_DEFAULT_STALL_MS;

  if (!flowMusicRouteMatches(params.conversationId)) {
    ctx.fail('unverified', 'The Flow Music tab shows another session.', {
      expected: params.conversationId,
    });
  }

  let signature = '';
  let changedAt = startedAt;
  let lastProgressAt = startedAt;
  let activeAt = startedAt;
  let sawBusy = false;

  const look = (): { readonly result: TurnsWaitReplyResult } | null => {
    const now = ctx.now();
    if (!flowMusicRouteMatches(params.conversationId)) {
      ctx.fail('cancelled', 'The tab left the Flow Music session.', { reason: 'route-changed' });
    }
    const err = findFlowMusicError();
    if (err) {
      ctx.fail('reply-failed', 'Flow Music could not finish the track.', { errorText: err });
    }

    const busy = hasFlowMusicBusy();
    sawBusy ||= busy;

    const { turn, turnIndex, audioBaseline } = findTurnAfter(params.afterUserTurnKey);
    const audios = turn ? readAudioElements(turn) : readAudioElements().slice(audioBaseline);
    const bodyText = turn ? normalizeForCompare(turn.textContent ?? '') : '';
    const audioUrls = audios.map(readAudioSrc).filter(Boolean);
    const hasContent = bodyText.length > 0 || audioUrls.length > 0;
    const nextSig = `${bodyText.length}:${bodyText.slice(-80)}:${audioUrls.join('|')}`;

    if (nextSig !== signature) {
      signature = nextSig;
      changedAt = now;
    }
    if (nextSig !== signature || busy) activeAt = now;
    if (busy) activeAt = now;

    if (hasContent && !busy && now - changedAt >= stableMs) {
      const assistantTurnKey = turn
        ? readTurnKey(turn, 'fm-assistant', turnIndex)
        : `fm-audio-${audioBaseline}-${readAudioElements().length}`;
      return {
        result: {
          assistantTurnKey,
          status: 'complete',
          elapsedMs: now - startedAt,
          evidence: {
            sawBusy,
            audioCount: audioUrls.length,
            stableForMs: now - changedAt,
          },
        },
      };
    }

    const phase: WaitReplyProgress['phase'] = !hasContent
      ? 'thinking'
      : busy
        ? 'streaming'
        : 'finalizing';
    if (now - lastProgressAt >= PROGRESS_EVERY_MS) {
      lastProgressAt = now;
      ctx.progress({ phase, textLength: bodyText.length, elapsedMs: now - startedAt });
    }
    if (now - activeAt >= stallMs) {
      ctx.fail('reply-stalled', 'Flow Music showed no activity for too long.', { phase });
    }
    if (now - startedAt >= timeoutMs) {
      ctx.fail('timeout', 'Flow Music did not finish in time.', { phase });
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

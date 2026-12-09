/**
 * `turns.waitReply` (passive) for AI Studio. Done when Run is idle again and
 * the reply (every model turn after the user turn, or a new song in the
 * music player) has stopped changing. A new chat is then saved as
 * `/prompts/<id>` a few seconds later; that id is waited for briefly and
 * reported as `conversation`.
 */
import {
  type TurnsWaitReplyParams,
  type TurnsWaitReplyResult,
  WAIT_REPLY_DEFAULT_STABLE_MS,
  WAIT_REPLY_DEFAULT_STALL_MS,
  WAIT_REPLY_DEFAULT_TIMEOUT_MS,
  type WaitReplyProgress,
} from '@/features/bridge/protocol';

import { hashText } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { PROGRESS_EVERY_MS } from '../../shared/siteHelpers';
import {
  aiStudioRouteMatches,
  isAiStudioPlaceholderId,
  isAiStudioRunning,
  readAiStudioPaymentGate,
  readAiStudioPromptId,
  readAiStudioSnackBar,
} from '../pageReaders';
import {
  readAiStudioSong,
  readReplyAfter,
  readReplyMedia,
  replyMarkdown,
  replyThoughts,
} from '../turnReaders';

const CYCLE_MS = 500;
const SAVE_WAIT_MS = 15_000;

interface Look {
  readonly signature: string;
  readonly textLength: number;
  readonly hasContent: boolean;
  readonly key: string | null;
}

function lookChat(userKey: string): Look {
  const reply = readReplyAfter(userKey) ?? [];
  const markdown = replyMarkdown(reply);
  const thoughts = replyThoughts(reply);
  const media = readReplyMedia(reply);
  return {
    signature: `${reply.length}:${hashText(markdown)}:${thoughts.length}:${media.map((m) => m.src).join('|')}`,
    textLength: markdown.length,
    hasContent: markdown !== '' || media.length > 0,
    key: reply.at(-1)?.key ?? null,
  };
}

function lookMusic(beforeKey: string): Look {
  const song = readAiStudioSong();
  const fresh = song !== null && song.key !== beforeKey;
  return {
    signature: fresh ? song.key : '',
    textLength: 0,
    hasContent: fresh,
    key: fresh ? song.key : null,
  };
}

export async function runAiStudioTurnsWaitReply(
  { ctx }: SiteOpContext,
  params: TurnsWaitReplyParams,
): Promise<TurnsWaitReplyResult> {
  const startedAt = ctx.now();
  const timeoutMs = params.timeoutMs ?? WAIT_REPLY_DEFAULT_TIMEOUT_MS;
  const stableMs = params.stableMs ?? WAIT_REPLY_DEFAULT_STABLE_MS;
  const stallMs = params.stallMs ?? WAIT_REPLY_DEFAULT_STALL_MS;
  const musicBefore = /^music-after:(.+)$/.exec(params.afterUserTurnKey)?.[1];
  const look = (): Look =>
    musicBefore === undefined ? lookChat(params.afterUserTurnKey) : lookMusic(musicBefore);

  if (!aiStudioRouteMatches(params.conversationId)) {
    ctx.fail('unverified', 'The AI Studio tab shows another prompt.', {
      expected: params.conversationId,
    });
  }
  if (musicBefore === undefined && readReplyAfter(params.afterUserTurnKey) === null) {
    ctx.fail('unverified', 'The prompt is not on the AI Studio page.', {
      afterUserTurnKey: params.afterUserTurnKey,
    });
  }

  let signature = '';
  let changedAt = startedAt;
  let activeAt = startedAt;
  let lastProgressAt = startedAt;
  let sawRunning = false;

  const poll = (): { readonly key: string } | null => {
    const now = ctx.now();
    const gate = readAiStudioPaymentGate();
    if (gate) ctx.fail('account-blocked', 'AI Studio asks for payment or an API key.', { gate });
    const running = isAiStudioRunning();
    sawRunning ||= running;
    const seen = look();
    if (seen.signature !== signature) {
      signature = seen.signature;
      changedAt = now;
      activeAt = now;
    }
    if (running) activeAt = now;
    if (!running && seen.hasContent && seen.key && now - changedAt >= stableMs) {
      return { key: seen.key };
    }
    if (!running && !seen.hasContent && sawRunning && now - activeAt >= stableMs) {
      ctx.fail('reply-failed', 'AI Studio ended the run without a reply.', {
        snackBar: readAiStudioSnackBar(),
      });
    }
    const phase: WaitReplyProgress['phase'] = !seen.hasContent
      ? 'thinking'
      : running
        ? 'streaming'
        : 'finalizing';
    if (now - lastProgressAt >= PROGRESS_EVERY_MS) {
      lastProgressAt = now;
      ctx.progress({ phase, textLength: seen.textLength, elapsedMs: now - startedAt });
    }
    if (now - activeAt >= stallMs) {
      ctx.fail('reply-stalled', 'AI Studio showed no activity for too long.', { phase });
    }
    if (now - startedAt >= timeoutMs) ctx.fail('timeout', 'AI Studio did not finish in time.');
    return null;
  };

  let done: { readonly key: string } | null = null;
  while (!done) {
    const now = ctx.now();
    const stableAt = changedAt + stableMs;
    const dueAt = Math.min(
      lastProgressAt + PROGRESS_EVERY_MS,
      activeAt + stallMs,
      startedAt + timeoutMs,
      stableAt > now ? stableAt : Number.POSITIVE_INFINITY,
    );
    done = await ctx.waitFor(poll, {
      timeoutMs: Math.max(0, dueAt - now),
      minGapMs: CYCLE_MS,
      recheckMs: CYCLE_MS,
    });
  }

  let conversation: TurnsWaitReplyResult['conversation'];
  if (musicBefore === undefined && isAiStudioPlaceholderId(params.conversationId)) {
    const saved = await ctx.waitFor(readAiStudioPromptId, {
      timeoutMs: budgetRemaining(ctx, SAVE_WAIT_MS),
      recheckMs: 250,
    });
    if (saved) conversation = { conversationId: saved, url: location.href };
  }
  return {
    assistantTurnKey: done.key,
    status: 'complete',
    elapsedMs: ctx.now() - startedAt,
    evidence: { sawRunning, stableForMs: ctx.now() - changedAt },
    ...(conversation ? { conversation } : {}),
  };
}

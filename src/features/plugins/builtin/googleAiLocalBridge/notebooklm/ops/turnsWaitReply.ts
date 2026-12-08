/**
 * `turns.waitReply` (passive) for NotebookLM (`notebook.google.com`).
 */
import {
  type TurnsWaitReplyParams,
  type TurnsWaitReplyResult,
  WAIT_REPLY_DEFAULT_STABLE_MS,
  WAIT_REPLY_DEFAULT_STALL_MS,
  WAIT_REPLY_DEFAULT_TIMEOUT_MS,
  type WaitReplyProgress,
} from '@/features/bridge/protocol';

import {
  isRendered,
  isVisuallyVisible,
  normalizeForCompare,
  queryAll,
} from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { PROGRESS_EVERY_MS, buttonLabelText } from '../../shared/siteHelpers';
import {
  hasNotebookLmBusy,
  readNotebookAssistantTurns,
  readNotebookLmId,
  readNotebookTurnKey,
  readNotebookUserTurns,
} from '../pageReaders';

const CYCLE_MS = 500;
const ERROR_RE = /something went wrong|unable to answer|error occurred|出错|无法回答/i;

function findAssistantAfter(afterUserTurnKey: string): {
  assistant: HTMLElement | null;
  assistantIndex: number;
} {
  const users = readNotebookUserTurns();
  const userIdx = users.findIndex(
    (u, i) => readNotebookTurnKey(u, 'nb-user', i) === afterUserTurnKey,
  );
  if (userIdx < 0) return { assistant: null, assistantIndex: -1 };
  const user = users[userIdx];
  const nextUser = users[userIdx + 1] ?? null;
  const assistants = readNotebookAssistantTurns();
  const idx = assistants.findIndex(
    (a) =>
      Boolean(user.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      (!nextUser ||
        Boolean(a.compareDocumentPosition(nextUser) & Node.DOCUMENT_POSITION_FOLLOWING)),
  );
  return { assistant: idx >= 0 ? assistants[idx] : null, assistantIndex: idx };
}

function findNotebookError(turn: HTMLElement): string | null {
  for (const el of queryAll<HTMLElement>(turn, '[role="alert"], .error-message')) {
    if (!isRendered(el)) continue;
    const text = normalizeForCompare(el.textContent ?? '');
    if (text && ERROR_RE.test(text)) return text;
  }
  return null;
}

function hasCompletedActions(turn: HTMLElement): boolean {
  return queryAll<HTMLElement>(turn, 'button').some((button) => {
    if (!isVisuallyVisible(button)) return false;
    const labels = [
      button.getAttribute('aria-label'),
      button.getAttribute('title'),
      button.getAttribute('mattooltip'),
      buttonLabelText(button),
    ];
    const icon = button.querySelector('mat-icon')?.textContent?.trim();
    return (
      labels.some((label) =>
        /^(?:copy|pin|thumb[_ ]up|thumb[_ ]down|copy (?:response|answer|text)|save to note|good response|bad response|复制|固定|保存到笔记|赞|踩)$/i.test(
          label?.trim() ?? '',
        ),
      ) ||
      (labels.every((label) => !label) &&
        /^(?:content_copy|push_pin|thumb_up|thumb_down)$/.test(icon ?? ''))
    );
  });
}

export async function runNotebookLmTurnsWaitReply(
  { ctx }: SiteOpContext,
  params: TurnsWaitReplyParams,
): Promise<TurnsWaitReplyResult> {
  const startedAt = ctx.now();
  const timeoutMs = params.timeoutMs ?? WAIT_REPLY_DEFAULT_TIMEOUT_MS;
  const stableMs = params.stableMs ?? WAIT_REPLY_DEFAULT_STABLE_MS;
  const stallMs = params.stallMs ?? WAIT_REPLY_DEFAULT_STALL_MS;

  const onRoute = (): boolean => readNotebookLmId() === params.conversationId;
  if (!onRoute()) {
    ctx.fail('unverified', 'The NotebookLM tab shows another notebook.', {
      expected: params.conversationId,
      actual: readNotebookLmId(),
    });
  }

  let contentKey = '';
  let maxTextLen = 0;
  let changedAt = startedAt;
  let lastProgressAt = startedAt;
  let activeAt = startedAt;
  let sawBusy = false;

  const look = (): { readonly result: TurnsWaitReplyResult } | null => {
    const now = ctx.now();
    if (!onRoute()) {
      ctx.fail('cancelled', 'The tab left the NotebookLM notebook.', { reason: 'route-changed' });
    }
    const { assistant, assistantIndex } = findAssistantAfter(params.afterUserTurnKey);
    if (assistant) {
      const err = findNotebookError(assistant);
      if (err) {
        ctx.fail('reply-failed', 'NotebookLM could not answer the query.', { errorText: err });
      }
    }

    const busy = hasNotebookLmBusy();
    sawBusy ||= busy;
    const text = assistant ? normalizeForCompare(assistant.textContent ?? '') : '';
    const nextKey = assistant ? `${text.length}:${text.slice(-80)}` : '';
    if (nextKey !== contentKey) {
      // Short loading labels can cycle through dots without making reply progress.
      if (text.length > maxTextLen || text.length >= 24) activeAt = now;
      maxTextLen = Math.max(maxTextLen, text.length);
      contentKey = nextKey;
      changedAt = now;
    }

    if (
      assistant &&
      text.length > 0 &&
      (hasCompletedActions(assistant) || (!busy && now - changedAt >= stableMs))
    ) {
      return {
        result: {
          assistantTurnKey: readNotebookTurnKey(assistant, 'nb-assistant', assistantIndex),
          status: 'complete',
          elapsedMs: now - startedAt,
          evidence: {
            sawBusy,
            stableForMs: now - changedAt,
          },
        },
      };
    }

    const phase: WaitReplyProgress['phase'] =
      !assistant || text.length === 0 ? 'thinking' : busy ? 'streaming' : 'finalizing';
    if (now - lastProgressAt >= PROGRESS_EVERY_MS) {
      lastProgressAt = now;
      ctx.progress({ phase, textLength: text.length, elapsedMs: now - startedAt });
    }
    if (now - activeAt >= stallMs) {
      ctx.fail('reply-stalled', 'NotebookLM showed no activity for too long.', { phase });
    }
    if (now - startedAt >= timeoutMs) {
      ctx.fail('timeout', 'NotebookLM did not finish in time.', { phase });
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

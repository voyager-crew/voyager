/**
 * `turns.waitReply` (passive) for Gemini Web (`gemini.google.com`):
 * watches for the assistant response to settle (stop control absent, no loading/
 * thinking spinner, stable body + action row or stable quiet window), supports
 * `autoConfirmResearch` to click the Deep Research plan confirmation button
 * (`/开始研究|start research/i`), and reports progress every 15 s.
 */
import { findGeminiComposerField, geminiComposerRootOf } from '@/core/gemini/composer/controls';
import { hasGeminiReplyActivity, readGeminiAssistantText } from '@/core/gemini/content/message';
import { isDeepResearchReportOpen } from '@/core/gemini/deepResearch/reportSurface';
import { getGeminiSelectorView } from '@/core/gemini/selectors';
import type { WakeScope } from '@/features/bridge/page/wake';
import {
  type TurnsWaitReplyParams,
  type TurnsWaitReplyResult,
  WAIT_REPLY_DEFAULT_STABLE_MS,
  WAIT_REPLY_DEFAULT_STALL_MS,
  WAIT_REPLY_DEFAULT_TIMEOUT_MS,
  type WaitReplyProgress,
} from '@/features/bridge/protocol';

import { isEnabledButton, isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import {
  findAssistantTurnAfterUserKey,
  findDeepResearchPanel,
  geminiConversationMatches,
  hasGeminiStopControl,
  queryGeminiMediaImages,
  readAssistantTurnKey,
  readGeminiConversationId,
} from '../pageReaders';

export const PROGRESS_EVERY_MS = 15_000;
const CYCLE_MS = 500;
const RESEARCH_CONFIRM_PATTERN = /开始研究|start\s*research/i;
const ERROR_COPY_PATTERN =
  /something went wrong|unable to generate|an error occurred|出错了|出了点问题|无法生成/i;
export function hasGeminiReplyActionRow(turn: HTMLElement): boolean {
  const actionSelector = [
    ...getGeminiSelectorView().profiles['responseActions.bars'],
    '.response-footer',
    'button[aria-label*="复制"]',
    'button[aria-label*="Copy" i]',
    'button[aria-label*="Good response" i]',
    'button[aria-label*="赞同"]',
  ].join(', ');
  return queryAll<HTMLElement>(turn, actionSelector).some(isRendered);
}

function extractBodyText(turn: HTMLElement): string {
  const body = normalizeForCompare(readGeminiAssistantText(turn));
  if (body) return body;
  if (isDeepResearchReportOpen()) {
    const panel = findDeepResearchPanel();
    if (panel) return normalizeForCompare(panel.textContent ?? '');
  }
  return '';
}

function mediaSourcesInTurn(turn: HTMLElement): string[] {
  const mediaEls = [
    ...queryGeminiMediaImages(turn),
    ...queryAll<HTMLElement>(turn, 'audio, video, audio source, video source').filter(isRendered),
  ];
  return mediaEls.map((el) => el.getAttribute('src') ?? '').filter(Boolean);
}

function findResearchConfirmButton(turn: HTMLElement): HTMLButtonElement | null {
  for (const btn of queryAll<HTMLButtonElement>(turn, 'button')) {
    if (!isRendered(btn) || !isEnabledButton(btn)) continue;
    const text = normalizeForCompare(
      [btn.textContent, btn.getAttribute('aria-label')].filter(Boolean).join(' '),
    );
    if (RESEARCH_CONFIRM_PATTERN.test(text)) return btn;
  }
  return null;
}

function findTurnError(turn: HTMLElement): string | null {
  for (const el of queryAll<HTMLElement>(turn, '.error-message, [role="alert"], .response-error')) {
    if (!isRendered(el)) continue;
    const text = normalizeForCompare(el.textContent ?? '');
    if (text && ERROR_COPY_PATTERN.test(text)) return text;
  }
  return null;
}

// Rechecks still cover portal moves, route changes and a replaced list.
function waitScope(host: HTMLElement | null): WakeScope[] | undefined {
  if (!host) return undefined;
  const field = findGeminiComposerField();
  const scope: WakeScope[] = [{ element: host }];
  if (field) scope.push({ element: geminiComposerRootOf(field) });
  if (host.parentElement)
    scope.push({ element: host.parentElement, subtree: false, attributeFilter: [] });
  return scope;
}

export async function runGeminiTurnsWaitReply(
  { ctx }: SiteOpContext,
  params: TurnsWaitReplyParams,
): Promise<TurnsWaitReplyResult> {
  const startedAt = ctx.now();
  const timeoutMs = params.timeoutMs ?? WAIT_REPLY_DEFAULT_TIMEOUT_MS;
  const stableMs = params.stableMs ?? WAIT_REPLY_DEFAULT_STABLE_MS;
  const stallMs = params.stallMs ?? WAIT_REPLY_DEFAULT_STALL_MS;

  const onRoute = (): boolean => geminiConversationMatches(params.conversationId);
  if (!onRoute()) {
    ctx.fail('unverified', 'The tab shows another conversation.', {
      expected: params.conversationId,
      actual: readGeminiConversationId(),
    });
  }

  let contentKey = '';
  let changedAt = startedAt;
  let lastProgressAt = startedAt;
  let activeAt = startedAt;
  let sawStop = false;
  let researchConfirmed = false;
  let phase: WaitReplyProgress['phase'] = 'thinking';
  let textLength = 0;

  // Reuse the first lookup for the initial synchronous probe.
  let initial = findAssistantTurnAfterUserKey(params.afterUserTurnKey);
  let watched = initial?.assistant ?? initial?.user ?? null;
  const look = (): { readonly result: TurnsWaitReplyResult } | 'rescope' | null => {
    const now = ctx.now();
    if (!onRoute()) {
      ctx.fail('cancelled', 'The tab left the conversation.', {
        reason: 'route-changed',
        conversationId: params.conversationId,
      });
    }

    const target = initial ?? findAssistantTurnAfterUserKey(params.afterUserTurnKey);
    initial = null;
    const reply = target?.assistant ?? null;
    const host = reply ?? target?.user ?? null;
    if (host !== watched) {
      watched = host;
      return 'rescope';
    }

    if (reply && params.autoConfirmResearch && !researchConfirmed) {
      const confirmBtn = findResearchConfirmButton(reply);
      if (confirmBtn) {
        ctx.click(confirmBtn);
        researchConfirmed = true;
        activeAt = now;
        changedAt = now;
      }
    }

    if (reply) {
      const err = findTurnError(reply);
      if (err) {
        ctx.fail('reply-failed', 'Gemini could not finish the reply.', {
          conversationId: params.conversationId,
          errorText: err,
        });
      }
    }

    const stop = hasGeminiStopControl();
    sawStop ||= stop;
    const loading = reply ? hasGeminiReplyActivity(reply) : false;
    const bodyText = reply ? extractBodyText(reply) : '';
    const media = reply ? mediaSourcesInTurn(reply) : [];
    const hasBody = bodyText.length > 0 || media.length > 0;
    const actions = reply ? hasGeminiReplyActionRow(reply) : false;
    const nextKey = reply ? `${bodyText.length}:${bodyText.slice(-80)}:${media.join('|')}` : '';
    const changed = nextKey !== contentKey;

    if (changed) {
      contentKey = nextKey;
      changedAt = now;
    }
    textLength = bodyText.length;
    if (changed || stop || loading) activeAt = now;

    const quiet = !stop && (!loading || actions);
    if (reply && target && hasBody && quiet && now - changedAt >= stableMs) {
      const assistantTurnKey = readAssistantTurnKey(reply, target.assistantIndex);
      return {
        result: {
          assistantTurnKey,
          status: 'complete',
          elapsedMs: now - startedAt,
          evidence: {
            sawStop,
            hasActions: actions,
            stableForMs: now - changedAt,
            researchConfirmed,
            deepResearchPanel: isDeepResearchReportOpen(),
          },
        },
      };
    }

    phase =
      !reply || !hasBody || loading ? 'thinking' : actions && quiet ? 'finalizing' : 'streaming';
    if (now - lastProgressAt >= PROGRESS_EVERY_MS) {
      lastProgressAt = now;
      ctx.progress({ phase, textLength, elapsedMs: now - startedAt });
    }
    if (now - activeAt >= stallMs) {
      ctx.fail('reply-stalled', 'The Gemini reply showed no activity for too long.', {
        conversationId: params.conversationId,
        phase,
        textLength,
        stalledForMs: now - activeAt,
      });
    }
    if (now - startedAt >= timeoutMs) {
      ctx.fail('timeout', 'The Gemini reply did not finish in time.', {
        conversationId: params.conversationId,
        phase,
        textLength,
      });
    }
    return null;
  };

  const onResume = (): void => {
    activeAt = ctx.now();
  };
  document.addEventListener('resume', onResume);
  try {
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
        scope: waitScope(watched),
      });
      if (found && found !== 'rescope') return found.result;
    }
  } finally {
    document.removeEventListener('resume', onResume);
  }
}

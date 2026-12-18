/**
 * `turns.waitReply` (passive) for Gemini Web (`gemini.google.com`):
 * watches for the assistant response to settle (stop control absent, no loading/
 * thinking spinner, stable body + action row or stable quiet window), supports
 * `autoConfirmResearch` to click the Deep Research plan confirmation button
 * (`/开始研究|start research/i`), and reports progress every 15 s.
 */
import { findGeminiComposerField, geminiComposerRootOf } from '@/core/gemini/composer/controls';
import { isDeepResearchReportOpen } from '@/core/gemini/deepResearch/reportSurface';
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
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  findAssistantTurnAfterUserKey,
  GEMINI_TEMP_CONVERSATION_ID,
  geminiConversationMatches,
  hasGeminiStopControl,
  isGeminiTempChatActive,
  isGeminiTempChatRequested,
  noteGeminiTempChatRequested,
  readAssistantTurnKey,
  readGeminiConversationId,
} from '../pageReaders';
import {
  GEMINI_QUIET_FINISH_MS,
  hasGeminiReplyFinishMarker,
  hasGeminiReplyWorkInProgress,
  isGeminiReplyQuiet,
  readGeminiReplyBody,
  readGeminiReplyMedia,
  readGeminiReplyContentKey,
} from '../replyState';
import { type GeminiSentPrompt, noteGeminiSentReply, readGeminiSentPrompt } from '../sentPrompt';
import { type GeminiReplyOwnership, createGeminiReplyOwnership } from './replyOwnership';

export const PROGRESS_EVERY_MS = 15_000;
const CYCLE_MS = 500;
const SAVE_WAIT_MS = 15_000;
const RESEARCH_CONFIRM_PATTERN = /开始研究|start\s*research/i;
const ERROR_COPY_PATTERN =
  /something went wrong|unable to generate|an error occurred|出错了|出了点问题|无法生成/i;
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

/**
 * composer.send's placeholder: a new chat that gets `/app/<id>` only after the send, maybe
 * only after the reply. A Temporary Chat never gets one, so wait only for a saved chat.
 */
async function handBackSavedId(
  ctx: SiteOpContext['ctx'],
  params: TurnsWaitReplyParams,
  result: TurnsWaitReplyResult,
  deadline: number,
  startRoute: string,
  ownership: GeminiReplyOwnership,
  sent: GeminiSentPrompt | null,
): Promise<TurnsWaitReplyResult> {
  if (params.conversationId !== GEMINI_TEMP_CONVERSATION_ID) return result;
  // Only an id under the route the chat started on (`/app` or `/gem/<gemId>`); stop once
  // the tab leaves it, since the person may have opened another page.
  // An id is handed back only with Gemini's own proof that our reply belongs to it; a
  // possibly wrong id is worse than none.
  const read = (): { id: string | null } | null => {
    const target = findAssistantTurnAfterUserKey(params.afterUserTurnKey, sent);
    if (!target || target === 'other-prompt' || !ownership.follow(target)) return { id: null };
    const path = location.pathname.replace(/\/$/, '');
    if (path === startRoute) return null;
    const rest = path.startsWith(startRoute + '/') ? path.slice(startRoute.length + 1) : null;
    const id = rest && !rest.includes('/') ? readGeminiConversationId() : null;
    if (!id || id !== rest) return { id: null };
    return ownership.proves(id) ? { id } : null;
  };
  const initial = read();
  const found =
    initial ??
    (isGeminiTempChatRequested() || isGeminiTempChatActive()
      ? null
      : await ctx.waitFor(read, {
          timeoutMs: Math.min(
            budgetRemaining(ctx, SAVE_WAIT_MS),
            Math.max(0, deadline - ctx.now()),
          ),
          recheckMs: 250,
        }));
  const savedId = found?.id;
  if (!savedId) return result;
  noteGeminiTempChatRequested(false);
  return { ...result, conversation: { conversationId: savedId, url: location.href } };
}

export async function runGeminiTurnsWaitReply(
  { ctx }: SiteOpContext,
  params: TurnsWaitReplyParams,
): Promise<TurnsWaitReplyResult> {
  const startedAt = ctx.now();
  const timeoutMs = params.timeoutMs ?? WAIT_REPLY_DEFAULT_TIMEOUT_MS;
  // The route a placeholder chat started on, without the id it may already have.
  const startPath = location.pathname.replace(/\/$/, '');
  const startRoute = readGeminiConversationId(startPath)
    ? startPath.slice(0, startPath.lastIndexOf('/'))
    : startPath;
  const stableMs = params.stableMs ?? WAIT_REPLY_DEFAULT_STABLE_MS;
  const stallMs = params.stallMs ?? WAIT_REPLY_DEFAULT_STALL_MS;

  const onRoute = (): boolean => geminiConversationMatches(params.conversationId);
  const placeholder = params.conversationId === GEMINI_TEMP_CONVERSATION_ID;
  const ownership = createGeminiReplyOwnership();
  // The prompt composer.send confirmed in this tab: the key must still name it.
  const sent = readGeminiSentPrompt(params.afterUserTurnKey);
  const findTarget = () => {
    const found = findAssistantTurnAfterUserKey(params.afterUserTurnKey, sent);
    if (found === 'other-prompt') {
      return ctx.fail('unverified', 'The tab no longer shows the prompt that was sent.', {
        reason: 'prompt-changed',
        conversationId: params.conversationId,
      });
    }
    return found;
  };
  if (!onRoute()) {
    ctx.fail('unverified', 'The tab shows another conversation.', {
      expected: params.conversationId,
      actual: readGeminiConversationId(),
    });
  }

  let contentKey = '';
  let changedAt = startedAt;
  let quietSince: number | null = null;
  let lastVisibility = document.visibilityState;
  let lastProgressAt = startedAt;
  let activeAt = startedAt;
  let sawStop = false;
  let researchConfirmed = false;
  let phase: WaitReplyProgress['phase'] = 'thinking';
  let textLength = 0;

  // Reuse the first lookup for the initial synchronous probe.
  let initial = findTarget();
  let watched = initial?.assistant ?? initial?.user ?? null;
  const look = (): { readonly result: TurnsWaitReplyResult } | 'rescope' | null => {
    const now = ctx.now();
    if (!onRoute()) {
      ctx.fail('cancelled', 'The tab left the conversation.', {
        reason: 'route-changed',
        conversationId: params.conversationId,
      });
    }

    const target = initial ?? findTarget();
    initial = null;
    const reply = target?.assistant ?? null;
    // A placeholder chat has no id to check the route against: follow our own reply.
    if (placeholder && !ownership.follow(target)) {
      ctx.fail('unverified', 'The tab shows another conversation.', {
        reason: 'conversation-changed',
        conversationId: params.conversationId,
      });
    }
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
        quietSince = null;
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
    const bodyText = reply ? readGeminiReplyBody(reply) : '';
    const media = reply ? readGeminiReplyMedia(reply) : [];
    const hasBody = bodyText.length > 0 || media.length > 0;
    const actions = reply ? hasGeminiReplyFinishMarker(reply) : false;
    const nextKey = reply ? readGeminiReplyContentKey(reply) : '';
    const changed = nextKey !== contentKey;

    if (changed) {
      contentKey = nextKey;
      changedAt = now;
    }
    // A hidden tab may never show the finish marker: there a reply that has stayed quiet
    // and unchanged without a break is done.
    // A frozen or re-shown tab, or a click, starts the quiet window over.
    const visibility = document.visibilityState;
    if (visibility !== lastVisibility) quietSince = null;
    lastVisibility = visibility;
    if (!reply || !isGeminiReplyQuiet(reply)) quietSince = null;
    else if (changed || quietSince === null) quietSince = now;
    const loading =
      !!reply &&
      hasGeminiReplyWorkInProgress(reply) &&
      !(quietSince !== null && now - quietSince >= GEMINI_QUIET_FINISH_MS);
    textLength = bodyText.length;
    if (changed || stop || loading) activeAt = now;

    const quiet = !stop && !loading;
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
    quietSince = null;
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
      if (found && found !== 'rescope') {
        const result = await handBackSavedId(
          ctx,
          params,
          found.result,
          startedAt + timeoutMs,
          startRoute,
          ownership,
          sent,
        );
        // turns.read checks that this reply still answers our prompt.
        noteGeminiSentReply(params.afterUserTurnKey, result.assistantTurnKey);
        return result;
      }
    }
  } finally {
    document.removeEventListener('resume', onResume);
  }
}

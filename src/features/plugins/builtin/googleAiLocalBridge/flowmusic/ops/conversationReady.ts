/**
 * `conversation.ready` (leased) for Flow Music (`www.flowmusic.app`).
 */
import type { ConversationReadyParams, ConversationReadyResult } from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { hasGoogleLoginControl } from '../../shared/siteHelpers';
import {
  findFlowMusicComposerField,
  isFlowMusicChatSettled,
  readFlowMusicConversationId,
} from '../pageReaders';

const SHELL_TIMEOUT_MS = 30_000;
/** The redirect to the ongoing chat and its history take about 3 s live (2026-12-15). */
const SETTLE_TIMEOUT_MS = 15_000;

export async function runFlowMusicConversationReady(
  { ctx }: SiteOpContext,
  params: ConversationReadyParams,
): Promise<ConversationReadyResult> {
  if (params.ensureMode && params.ensureMode !== 'chat') {
    return ctx.fail('mode-unavailable', `Flow Music does not support ${params.ensureMode} mode.`);
  }

  const shell = await ctx.waitFor(
    () => {
      if (hasGoogleLoginControl()) return { kind: 'login' as const };
      const field = findFlowMusicComposerField();
      if (field) return { kind: 'ready' as const, field };
      return null;
    },
    { timeoutMs: budgetRemaining(ctx, SHELL_TIMEOUT_MS) },
  );

  if (!shell) return ctx.fail('timeout', 'Flow Music composer did not appear.');
  if (shell.kind === 'login') {
    return ctx.fail('login-required', 'Flow Music is not signed in on this tab.');
  }

  // The redesigned composer (inside `[data-prompt-box]`) shows on `/session`
  // before the redirect to the ongoing chat, which resets it: wait for the
  // chat's history. An empty side chat goes on after the wait.
  let settled: true | null = null;
  if (shell.field.closest('[data-prompt-box]')) {
    settled = await ctx.waitFor(() => (isFlowMusicChatSettled() ? true : null), {
      timeoutMs: budgetRemaining(ctx, SETTLE_TIMEOUT_MS),
    });
    if (!findFlowMusicComposerField()) {
      return ctx.fail('selector-missing', 'Flow Music composer went away while the chat loaded.');
    }
  }

  const conversationId = readFlowMusicConversationId();
  const expected = params.expect?.conversationId;
  if (expected !== undefined && expected !== conversationId) {
    ctx.fail('unverified', 'The Flow Music tab shows another session.', {
      expected,
      actual: conversationId,
    });
  }

  return {
    url: location.href,
    conversationId,
    loggedIn: true,
    mode: 'chat',
    evidence: {
      title: normalizeForCompare(document.title),
      chatSettled: Boolean(settled),
    },
  };
}

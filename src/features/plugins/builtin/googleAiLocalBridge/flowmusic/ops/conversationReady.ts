/**
 * `conversation.ready` (leased) for Flow Music (`www.flowmusic.app`).
 */
import type { ConversationReadyParams, ConversationReadyResult } from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { hasGoogleLoginControl } from '../../shared/siteHelpers';
import { findFlowMusicComposerField, readFlowMusicConversationId } from '../pageReaders';

const SHELL_TIMEOUT_MS = 30_000;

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
    evidence: { title: normalizeForCompare(document.title) },
  };
}

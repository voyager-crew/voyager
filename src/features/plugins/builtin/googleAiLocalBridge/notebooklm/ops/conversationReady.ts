/**
 * `conversation.ready` (leased) for NotebookLM (`notebook.google.com`).
 */
import type { ConversationReadyParams, ConversationReadyResult } from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { hasGoogleLoginControl } from '../../shared/siteHelpers';
import {
  findNotebookLmComposerField,
  hasNotebookLmBusy,
  isNotebookLmHomePage,
  readNotebookLmId,
} from '../pageReaders';

const SHELL_TIMEOUT_MS = 30_000;

export async function runNotebookLmConversationReady(
  { ctx }: SiteOpContext,
  params: ConversationReadyParams,
): Promise<ConversationReadyResult> {
  if (params.ensureMode && params.ensureMode !== 'chat') {
    return ctx.fail('mode-unavailable', `NotebookLM does not support ${params.ensureMode} mode.`);
  }

  const shell = await ctx.waitFor(
    () => {
      if (findNotebookLmComposerField() || isNotebookLmHomePage())
        return { kind: 'ready' as const };
      if (hasGoogleLoginControl()) return { kind: 'login' as const };
      return null;
    },
    { timeoutMs: budgetRemaining(ctx, SHELL_TIMEOUT_MS) },
  );
  if (!shell) return ctx.fail('timeout', 'NotebookLM did not finish loading.');
  if (shell.kind === 'login') {
    return ctx.fail('login-required', 'NotebookLM is not signed in on this tab.');
  }

  const expected = params.expect?.conversationId;
  const notebookId = readNotebookLmId();
  if (expected !== undefined && expected !== notebookId) {
    ctx.fail('unverified', 'The NotebookLM tab shows another notebook.', {
      expected,
      actual: notebookId,
    });
  }

  // Keep conversation.ready read-only on `/`: project.create owns notebook creation.
  if (!notebookId && !findNotebookLmComposerField()) {
    return {
      url: location.href,
      conversationId: null,
      loggedIn: true,
      mode: 'chat',
      evidence: {
        onHome: true,
        title: normalizeForCompare(document.title),
      },
    };
  }

  let field = await ctx.waitFor(
    () => {
      const candidate = findNotebookLmComposerField();
      return candidate && !hasNotebookLmBusy() ? candidate : null;
    },
    { timeoutMs: budgetRemaining(ctx, SHELL_TIMEOUT_MS) },
  );
  if (!field) field = findNotebookLmComposerField();
  if (!field) return ctx.fail('selector-missing', 'NotebookLM query composer did not appear.');

  return {
    url: location.href,
    conversationId: notebookId,
    loggedIn: true,
    mode: 'chat',
    evidence: {
      onHome: false,
      title: normalizeForCompare(document.title),
    },
  };
}

/**
 * `conversation.ready` (leased) for NotebookLM (`notebook.google.com`).
 */
import type { ConversationReadyParams, ConversationReadyResult } from '@/features/bridge/protocol';

import { normalizeForCompare, pressEscape } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { hasGoogleLoginControl, isButtonClickable } from '../../shared/siteHelpers';
import {
  findNewNotebookButton,
  findNotebookLmComposerField,
  isNotebookLmHomePage,
  readNotebookLmId,
} from '../pageReaders';

const SHELL_TIMEOUT_MS = 30_000;
const CREATE_TIMEOUT_MS = 15_000;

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
  let notebookId = readNotebookLmId();
  if (expected !== undefined && expected !== notebookId) {
    ctx.fail('unverified', 'The NotebookLM tab shows another notebook.', {
      expected,
      actual: notebookId,
    });
  }

  let createdNotebook = false;
  if (!notebookId && expected === undefined && !findNotebookLmComposerField()) {
    const newBtn = findNewNotebookButton();
    if (newBtn && isButtonClickable(newBtn)) {
      ctx.allowRoute('/notebook/');
      ctx.click(newBtn);
      createdNotebook = true;
      const entered = await ctx.waitFor(
        () => {
          const id = readNotebookLmId();
          if (id) ctx.allowRoute(location.pathname);
          return id && findNotebookLmComposerField() ? id : null;
        },
        { timeoutMs: budgetRemaining(ctx, CREATE_TIMEOUT_MS) },
      );
      if (!entered) {
        return ctx.fail('unverified', 'NotebookLM did not open a new notebook workspace.', {
          route: location.pathname,
        });
      }
      notebookId = entered;
      // Dismiss any auto-opened add-source modal so composer stays clear if needed.
      if (
        document.querySelector('source-picker[role="dialog"], mat-dialog-container source-picker')
      ) {
        pressEscape(document);
      }
    }
  }

  const field = await ctx.waitFor(() => findNotebookLmComposerField(), {
    timeoutMs: budgetRemaining(ctx, SHELL_TIMEOUT_MS),
  });
  if (!field) return ctx.fail('selector-missing', 'NotebookLM query composer did not appear.');

  return {
    url: location.href,
    conversationId: notebookId,
    loggedIn: true,
    mode: 'chat',
    evidence: {
      createdNotebook,
      title: normalizeForCompare(document.title),
    },
  };
}

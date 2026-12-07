/**
 * `conversation.ready` (leased) for Google Flow (`flow.google.com`).
 */
import type { ConversationReadyParams, ConversationReadyResult } from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  buttonLabelText,
  hasGoogleLoginControl,
  isButtonClickable,
} from '../../shared/siteHelpers';
import {
  findFlowChangelogDialog,
  findFlowComposerField,
  findFlowNewProjectButton,
  isFlowHomePage,
  readFlowAccountEvidence,
  readFlowProjectId,
} from '../pageReaders';

const SHELL_TIMEOUT_MS = 30_000;
const DIALOG_STEP_TIMEOUT_MS = 3_000;
const PROJECT_CREATE_TIMEOUT_MS = 15_000;

export async function dismissFlowChangelogIfPresent(ctx: SiteOpContext['ctx']): Promise<boolean> {
  let dismissed = false;
  for (let step = 0; step < 10; step += 1) {
    const dialog = findFlowChangelogDialog();
    if (!dialog) break;
    const buttons = queryAll<HTMLButtonElement>(dialog, 'button').filter(isRendered);
    const startBtn = buttons.find((b) =>
      /开始使用|get\s*started|done|关闭|close/i.test(buttonLabelText(b)),
    );
    const nextBtn = buttons.find((b) => /^(?:下一步|next)$/i.test(buttonLabelText(b)));
    if (startBtn && isButtonClickable(startBtn)) {
      ctx.click(startBtn);
      dismissed = true;
      await ctx.waitFor(() => (findFlowChangelogDialog() ? null : true), {
        timeoutMs: budgetRemaining(ctx, DIALOG_STEP_TIMEOUT_MS),
      });
      continue;
    }
    if (nextBtn && isButtonClickable(nextBtn)) {
      ctx.click(nextBtn);
      dismissed = true;
      await ctx.sleep(100);
      continue;
    }
    break;
  }
  return dismissed;
}

export async function runFlowConversationReady(
  { ctx }: SiteOpContext,
  params: ConversationReadyParams,
): Promise<ConversationReadyResult> {
  if (params.ensureMode && params.ensureMode !== 'chat') {
    return ctx.fail('mode-unavailable', `Google Flow does not support ${params.ensureMode} mode.`);
  }

  const shell = await ctx.waitFor(
    () => {
      if (findFlowChangelogDialog()) return { kind: 'ready' as const };
      if (findFlowComposerField() || isFlowHomePage()) return { kind: 'ready' as const };
      if (hasGoogleLoginControl()) return { kind: 'login' as const };
      return null;
    },
    { timeoutMs: budgetRemaining(ctx, SHELL_TIMEOUT_MS) },
  );
  if (!shell) return ctx.fail('timeout', 'Google Flow did not finish loading.');
  if (shell.kind === 'login') {
    return ctx.fail('login-required', 'Google Flow is not signed in on this tab.');
  }

  const changelogDismissed = await dismissFlowChangelogIfPresent(ctx);

  const expected = params.expect?.conversationId;
  const currentId = readFlowProjectId();
  if (expected !== undefined && expected !== currentId) {
    ctx.fail('unverified', 'The Google Flow tab shows another project.', {
      expected,
      actual: currentId,
    });
  }

  let createdProject = false;
  if (!currentId && expected === undefined && !findFlowComposerField()) {
    const newBtn = findFlowNewProjectButton();
    if (newBtn && isButtonClickable(newBtn)) {
      ctx.allowRoute('/project/');
      ctx.click(newBtn);
      createdProject = true;
      const entered = await ctx.waitFor(
        () => {
          const id = readFlowProjectId();
          const field = findFlowComposerField();
          if (id) ctx.allowRoute(location.pathname);
          return id && field ? id : null;
        },
        { timeoutMs: budgetRemaining(ctx, PROJECT_CREATE_TIMEOUT_MS) },
      );
      if (!entered) {
        return ctx.fail('unverified', 'Google Flow did not open a new project workspace.', {
          route: location.pathname,
        });
      }
    }
  }

  const field = await ctx.waitFor(() => findFlowComposerField(), {
    timeoutMs: budgetRemaining(ctx, SHELL_TIMEOUT_MS),
  });
  if (!field) return ctx.fail('selector-missing', 'Google Flow composer did not appear.');

  const projectId = readFlowProjectId();
  return {
    url: location.href,
    conversationId: projectId,
    loggedIn: true,
    mode: 'chat',
    evidence: {
      changelogDismissed,
      createdProject,
      ...readFlowAccountEvidence(),
      title: normalizeForCompare(document.title),
    },
  };
}

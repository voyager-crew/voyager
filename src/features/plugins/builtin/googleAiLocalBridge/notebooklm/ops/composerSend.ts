/**
 * `composer.send` (leased) for NotebookLM (`notebook.google.com`).
 */
import {
  type ComposerSendParams,
  type ComposerSendResult,
  bridgeError,
} from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import { OpFailure, budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { RECENT_INPUT_MS, isButtonClickable } from '../../shared/siteHelpers';
import {
  findNotebookLmComposerField,
  findNotebookLmSendButton,
  hasNotebookLmBusy,
  readNotebookLmDraft,
  readNotebookLmId,
  readNotebookTurnKey,
  readNotebookUserTurns,
} from '../pageReaders';

const COMPOSER_TIMEOUT_MS = 10_000;
const FILL_CONFIRM_MS = 1_500;
const SEND_ENABLED_TIMEOUT_MS = 5_000;
const CONFIRM_TIMEOUT_MS = 15_000;

export async function runNotebookLmComposerSend(
  { ctx, activity }: SiteOpContext,
  params: ComposerSendParams,
): Promise<ComposerSendResult> {
  const startId = readNotebookLmId();
  if (params.expect && startId !== params.expect.conversationId) {
    ctx.fail('unverified', 'The NotebookLM tab shows another notebook.', {
      expected: params.expect.conversationId,
      actual: startId,
    });
  }
  if (!startId) {
    return ctx.fail('unverified', 'Open or create a NotebookLM notebook before sending a query.');
  }

  const field = await ctx.waitFor(() => findNotebookLmComposerField(), {
    timeoutMs: budgetRemaining(ctx, COMPOSER_TIMEOUT_MS),
  });
  if (!field) return ctx.fail('selector-missing', 'NotebookLM query box was not found.');

  if (readNotebookLmDraft(field) !== '') {
    ctx.fail('composer-busy', 'NotebookLM query box holds a draft.', { reason: 'draft' });
  }
  if (activity.hadRecentUserInput(RECENT_INPUT_MS)) {
    ctx.fail('composer-busy', 'The person is using the NotebookLM query box.', {
      reason: 'recent-input',
    });
  }
  if (hasNotebookLmBusy()) {
    ctx.fail('composer-busy', 'NotebookLM is still generating a response.', {
      reason: 'generating',
    });
  }

  const baseline = new Set(
    readNotebookUserTurns().map((el, i) => readNotebookTurnKey(el, 'nb-user', i)),
  );
  const wanted = normalizeForCompare(params.text);
  ctx.insertText(field, params.text);

  let sendBtn: HTMLElement;
  try {
    const filled = await ctx.waitFor(() => (readNotebookLmDraft(field) === wanted ? true : null), {
      timeoutMs: budgetRemaining(ctx, FILL_CONFIRM_MS),
    });
    if (!filled) {
      ctx.fail('unverified', 'NotebookLM query box did not take the prompt.', { stage: 'fill' });
    }
    const candidate = await ctx.waitFor(
      () => {
        const btn = findNotebookLmSendButton(field);
        return isButtonClickable(btn) ? btn : null;
      },
      { timeoutMs: budgetRemaining(ctx, SEND_ENABLED_TIMEOUT_MS) },
    );
    if (!candidate) {
      return ctx.fail('selector-missing', 'NotebookLM Submit button did not become enabled.');
    }
    sendBtn = candidate;
  } catch (error) {
    if (!activity.hadRecentUserInput(RECENT_INPUT_MS) && readNotebookLmDraft(field) === wanted) {
      try {
        ctx.clearText(field);
      } catch {
        // ignore
      }
    }
    throw error;
  }

  ctx.click(sendBtn);
  ctx.endPageEvents();

  const prefix = wanted.slice(0, 120);
  const confirmed = await ctx.waitFor(
    () => {
      const users = readNotebookUserTurns();
      const idx = users.length - 1;
      const newest = idx >= 0 ? users[idx] : null;
      const key = newest ? readNotebookTurnKey(newest, 'nb-user', idx) : '';
      const text = newest ? normalizeForCompare(newest.textContent ?? '') : '';
      if (newest && key && !baseline.has(key) && text.startsWith(prefix)) {
        return key;
      }
      return null;
    },
    { timeoutMs: budgetRemaining(ctx, CONFIRM_TIMEOUT_MS) },
  );

  if (!confirmed) {
    throw new OpFailure(
      bridgeError('send-unverified', 'NotebookLM Submit was pressed but could not be confirmed.', {
        sent: 'unknown',
      }),
    );
  }

  return {
    conversationId: startId,
    url: location.href,
    userTurnKey: confirmed,
  };
}

/**
 * `composer.send` (leased) for Google Flow (`flow.google.com`).
 */
import {
  type ComposerSendParams,
  type ComposerSendResult,
  bridgeError,
} from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import { OpFailure, budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { RECENT_INPUT_MS, chipMatchesName, isButtonClickable } from '../../shared/siteHelpers';
import {
  findFlowComposerField,
  findFlowGenerateButton,
  flowComposerRootOf,
  hasFlowGeneratingBusy,
  readFlowAttachmentChips,
  readFlowDraft,
  readFlowGeneratedMedia,
  readFlowProjectId,
} from '../pageReaders';
import { findFrameSlots, isSlotFilled } from './frameSlots';

const COMPOSER_TIMEOUT_MS = 10_000;
const FILL_CONFIRM_MS = 1_500;
const SEND_NUDGE_AFTER_MS = 1_000;
const SEND_ENABLED_TIMEOUT_MS = 8_000;
const CONFIRM_TIMEOUT_MS = 15_000;

export async function runFlowComposerSend(
  { ctx, activity }: SiteOpContext,
  params: ComposerSendParams,
): Promise<ComposerSendResult> {
  const startId = readFlowProjectId();
  if (params.expect && startId !== params.expect.conversationId) {
    ctx.fail('unverified', 'The Flow tab shows another project.', {
      expected: params.expect.conversationId,
      actual: startId,
    });
  }

  const field = await ctx.waitFor(() => findFlowComposerField(), {
    timeoutMs: budgetRemaining(ctx, COMPOSER_TIMEOUT_MS),
  });
  if (!field) return ctx.fail('selector-missing', 'The Google Flow composer was not found.');

  const root = flowComposerRootOf(field);
  if (readFlowDraft(field) !== '') {
    ctx.fail('composer-busy', 'The Flow composer holds a draft.', { reason: 'draft' });
  }
  const expected = params.expectAttachments ?? [];
  // Frame slots show the image but not its name, so frames count filled slots.
  const frameSlots = findFrameSlots();
  const chips = readFlowAttachmentChips(root);
  const held = frameSlots.length > 0 ? frameSlots.filter(isSlotFilled).length : chips.length;
  if (expected.length === 0 && held > 0) {
    ctx.fail('composer-busy', 'The Flow composer holds attachments.', { reason: 'attachments' });
  }
  if (frameSlots.length > 0 && expected.length > 0 && held !== expected.length) {
    ctx.fail('attachment-rejected', 'A frame is missing from the Flow composer.', {
      expected: expected.length,
      filled: held,
    });
  }
  if (frameSlots.length === 0 && expected.length > 0) {
    const missing = expected.filter((n) => !chips.some((c) => chipMatchesName(c, n)));
    if (missing.length > 0) {
      ctx.fail('attachment-rejected', 'An expected ingredient is not in the Flow composer.', {
        missing,
      });
    }
  }
  if (activity.hadRecentUserInput(RECENT_INPUT_MS)) {
    ctx.fail('composer-busy', 'The person is using the Flow composer.', { reason: 'recent-input' });
  }
  if (hasFlowGeneratingBusy()) {
    ctx.fail('composer-busy', 'Google Flow is still generating.', { reason: 'generating' });
  }

  const baselineCount = readFlowGeneratedMedia().length;
  const wanted = normalizeForCompare(params.text);
  ctx.insertText(field, params.text);

  let generateBtn: HTMLElement;
  try {
    const filled = await ctx.waitFor(() => (readFlowDraft(field) === wanted ? true : null), {
      timeoutMs: budgetRemaining(ctx, FILL_CONFIRM_MS),
    });
    if (!filled) {
      ctx.fail('unverified', 'The Flow composer did not take the prompt.', { stage: 'fill' });
    }
    const waitEnabledStart = ctx.now();
    const probeGenerateButton = (): HTMLElement | null => {
      const btn = findFlowGenerateButton(field);
      return isButtonClickable(btn) ? btn : null;
    };
    let candidate = await ctx.waitFor(probeGenerateButton, {
      timeoutMs: Math.min(SEND_NUDGE_AFTER_MS, budgetRemaining(ctx, SEND_ENABLED_TIMEOUT_MS)),
    });
    if (!candidate) {
      const remaining = Math.min(
        Math.max(0, SEND_ENABLED_TIMEOUT_MS - (ctx.now() - waitEnabledStart)),
        budgetRemaining(ctx, SEND_ENABLED_TIMEOUT_MS),
      );
      if (remaining > 0) {
        if (readFlowDraft(field) === wanted) {
          ctx.dispatch(
            field,
            new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '' }),
          );
        }
        candidate = await ctx.waitFor(probeGenerateButton, { timeoutMs: remaining });
      }
    }
    if (!candidate) {
      return ctx.fail('selector-missing', 'The Flow Generate button did not become enabled.');
    }
    generateBtn = candidate;
  } catch (error) {
    if (!activity.hadRecentUserInput(RECENT_INPUT_MS) && readFlowDraft(field) === wanted) {
      try {
        ctx.clearText(field);
      } catch {
        // ignore if op terminated
      }
    }
    throw error;
  }

  ctx.allowRoute('/project/');
  ctx.click(generateBtn);
  ctx.endPageEvents();

  const confirmed = await ctx.waitFor(
    () => {
      const id = readFlowProjectId();
      if (id) ctx.allowRoute(location.pathname);
      const started =
        readFlowDraft(field) === '' ||
        hasFlowGeneratingBusy() ||
        readFlowGeneratedMedia().length > baselineCount;
      return id && started ? id : null;
    },
    { timeoutMs: budgetRemaining(ctx, CONFIRM_TIMEOUT_MS) },
  );

  if (!confirmed) {
    throw new OpFailure(
      bridgeError('send-unverified', 'Flow Generate was pressed but could not be confirmed.', {
        sent: 'unknown',
      }),
    );
  }

  return {
    conversationId: confirmed,
    url: location.href,
    userTurnKey: `flow-batch-${baselineCount}`,
  };
}

/**
 * `composer.attach` (leased) for Google Flow (`flow.google.com`):
 * uploads ingredients via `input[type="file"]` (or clicks `在提示框中添加素材` /
 * `Add` to reveal it), then waits for chips to settle; in frames mode the
 * files go into the Start and End slots (`./frameSlots.ts`).
 */
import type { ComposerAttachParams, ComposerAttachResult } from '@/features/bridge/protocol';

import { isRendered, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { ComposerActivity, SiteOpContext } from '../../shared/runtime';
import {
  RECENT_INPUT_MS,
  buttonLabelText,
  chipMatchesName,
  injectFilesIntoInput,
  isButtonClickable,
  pullBlobsAsFiles,
} from '../../shared/siteHelpers';
import {
  findFlowComposerField,
  flowComposerRootOf,
  hasFlowGeneratingBusy,
  hasFlowUploadBusy,
  readFlowAttachmentChips,
  readFlowDraft,
} from '../pageReaders';
import { fillFrameSlots, findFrameSlots } from './frameSlots';

const COMPOSER_TIMEOUT_MS = 10_000;
const PREVIEW_TIMEOUT_MS = 25_000;
const SETTLE_MS = 1_000;

function findFlowFileInput(root: HTMLElement): HTMLInputElement | null {
  return (
    queryAll<HTMLInputElement>(root, 'input[type="file"]')[0] ??
    queryAll<HTMLInputElement>(document, 'input[type="file"]')[0] ??
    null
  );
}

function findAddIngredientTrigger(root: HTMLElement): HTMLButtonElement | null {
  return (
    queryAll<HTMLButtonElement>(root, 'button').find(
      (btn) =>
        isRendered(btn) &&
        isButtonClickable(btn) &&
        /添加素材|add\s*ingredient|add\s*frame|upload|添加|^\+$/i.test(buttonLabelText(btn)),
    ) ?? null
  );
}

function checkComposerFree(
  ctx: SiteOpContext['ctx'],
  field: HTMLElement,
  activity: ComposerActivity,
): void {
  const root = flowComposerRootOf(field);
  if (readFlowDraft(field) !== '') {
    ctx.fail('composer-busy', 'The Flow composer holds a draft.', { reason: 'draft' });
  }
  if (readFlowAttachmentChips(root).length > 0) {
    ctx.fail('composer-busy', 'The Flow composer already holds ingredients.', {
      reason: 'attachments',
    });
  }
  if (activity.hadRecentUserInput(RECENT_INPUT_MS)) {
    ctx.fail('composer-busy', 'The person is using the Flow composer.', { reason: 'recent-input' });
  }
  if (hasFlowGeneratingBusy()) {
    ctx.fail('composer-busy', 'Google Flow is still generating.', { reason: 'generating' });
  }
}

export async function runFlowComposerAttach(
  { ctx, activity, readChunk }: SiteOpContext,
  params: ComposerAttachParams,
): Promise<ComposerAttachResult> {
  const names = params.blobs.map((b) => b.name);
  const field = await ctx.waitFor(() => findFlowComposerField(), {
    timeoutMs: budgetRemaining(ctx, COMPOSER_TIMEOUT_MS),
  });
  if (!field) return ctx.fail('selector-missing', 'The Google Flow composer was not found.');
  checkComposerFree(ctx, field, activity);

  const { files, totalBytes } = await pullBlobsAsFiles(ctx, params.blobs, readChunk);
  const root = flowComposerRootOf(field);
  if (!field.isConnected) ctx.fail('selector-missing', 'The Flow composer went away.');
  checkComposerFree(ctx, field, activity);

  // Frames mode has Start and End slots instead of a file input: in order.
  const slots = findFrameSlots();
  if (slots.length > 0) {
    const dispatchedAt = ctx.now();
    await fillFrameSlots(ctx, slots, files);
    return {
      attached: names.map((name) => ({ name, method: 'input' })),
      evidence: { files: names.length, bytes: totalBytes, settledMs: ctx.now() - dispatchedAt },
    };
  }

  let fileInput = findFlowFileInput(root);
  if (!fileInput) {
    const addBtn = findAddIngredientTrigger(root);
    if (addBtn) {
      ctx.click(addBtn);
      fileInput = await ctx.waitFor(() => findFlowFileInput(root), {
        timeoutMs: budgetRemaining(ctx, 5_000),
      });
    }
  }
  if (!fileInput) {
    return ctx.fail('selector-missing', 'No file input was found in Google Flow composer.');
  }

  injectFilesIntoInput(ctx, fileInput, files, 'Google Flow');
  ctx.endPageEvents();

  const dispatchedAt = ctx.now();
  const missingNames = (): string[] => {
    const chips = readFlowAttachmentChips(root);
    return names.filter((n) => !chips.some((chip) => chipMatchesName(chip, n)));
  };

  const shown = await ctx.waitFor(() => (missingNames().length === 0 ? true : null), {
    timeoutMs: budgetRemaining(ctx, PREVIEW_TIMEOUT_MS),
  });
  if (!shown) {
    return ctx.fail('attachment-rejected', 'Google Flow did not accept the ingredient.', {
      missing: missingNames(),
    });
  }

  let stableSince: number | null = null;
  const settled = await ctx.waitFor(
    () => {
      const at = ctx.now();
      if (missingNames().length > 0 || hasFlowUploadBusy(root)) {
        stableSince = null;
        return null;
      }
      stableSince ??= at;
      return at - stableSince >= SETTLE_MS ? true : null;
    },
    { timeoutMs: budgetRemaining(ctx, 30_000), recheckMs: 250 },
  );
  if (!settled) {
    return ctx.fail('timeout', 'The Flow ingredient upload did not finish in time.');
  }

  return {
    attached: names.map((name) => ({ name, method: 'input' })),
    evidence: { files: names.length, bytes: totalBytes, settledMs: ctx.now() - dispatchedAt },
  };
}

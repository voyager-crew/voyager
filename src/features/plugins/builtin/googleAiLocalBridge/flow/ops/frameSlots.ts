/**
 * Flow's frames mode (December 2026): the composer holds a Start and an End
 * slot instead of a file input. Each slot opens a "Select a frame image"
 * picker whose "Upload media" button adds a file input to the page. The file
 * goes in there and lands in the picker's asset list (selected only when it
 * is the first); selecting it and "Add to prompt" put it in the slot. The
 * first upload on an account shows an image-rights notice only the person
 * may agree to, so the op stops there instead of answering it.
 */
import { isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText, injectFilesIntoInput } from '../../shared/siteHelpers';
import { hasFlowGeneratingBusy } from '../pageReaders';

const STEP_TIMEOUT_MS = 8_000;
const FILL_TIMEOUT_MS = 30_000;
const SETTLE_TIMEOUT_MS = 30_000;

/** The Start and End slots, in that order, when the composer is in frames mode. */
export function findFrameSlots(): HTMLElement[] {
  return queryAll<HTMLElement>(document, 'flow-ingredient-bar .frame-trigger').filter(
    (slot) => isRendered(slot) && !slot.closest('flow-agent-panel'),
  );
}

/** Holds an image and is done loading it (a loading chip reads aria-busy="true"). */
export function isSlotFilled(slot: HTMLElement): boolean {
  if (slot.querySelector('[aria-busy="true"], [role="progressbar"], mat-progress-spinner')) {
    return false;
  }
  return slot.querySelector('.empty-chip') === null || slot.querySelector('img') !== null;
}

function findConsentDialog(): HTMLElement | null {
  const byTag = document.querySelector<HTMLElement>('flow-upload-consent-dialog');
  if (byTag && isRendered(byTag)) return byTag;
  return (
    queryAll<HTMLElement>(document, '[role="dialog"], mat-dialog-container').find(
      (dialog) =>
        isRendered(dialog) &&
        /rights to use this image|使用此图片的权利/i.test(
          normalizeForCompare(dialog.textContent ?? ''),
        ),
    ) ?? null
  );
}

/** The picker's asset row titled `name` (the upload lands there, not always selected). */
function findAsset(name: string): HTMLElement | null {
  return (
    queryAll<HTMLElement>(document, '.cdk-overlay-pane .asset-item').find(
      (item) =>
        isRendered(item) &&
        normalizeForCompare(
          item.querySelector('.asset-title')?.textContent ?? item.textContent ?? '',
        ) === name,
    ) ?? null
  );
}

function isActive(item: HTMLElement): boolean {
  return (
    item.classList.contains('asset-item-active') || item.getAttribute('aria-selected') === 'true'
  );
}

/** "Add to prompt", once the picker has selected the asset named `name`. */
function findAddToPrompt(name: string): HTMLButtonElement | null {
  const asset = findAsset(name);
  if (!asset || !isActive(asset)) return null;
  return (
    queryAll<HTMLButtonElement>(document, '.cdk-overlay-pane button').find(
      (btn) =>
        isRendered(btn) &&
        !btn.disabled &&
        /add\s*to\s*prompt|添加到提示/i.test(buttonLabelText(btn)),
    ) ?? null
  );
}

function findUploadButton(): HTMLButtonElement | null {
  return (
    queryAll<HTMLButtonElement>(document, '.cdk-overlay-pane button').find(
      (btn) => isRendered(btn) && /upload\s*media|上传媒体/i.test(buttonLabelText(btn)),
    ) ?? null
  );
}

/** `files[i]` into slot `i` (Start, then End); refuses more files than slots. */
export async function fillFrameSlots(
  ctx: SiteOpContext['ctx'],
  slots: readonly HTMLElement[],
  files: readonly File[],
): Promise<void> {
  if (files.length > slots.length) {
    ctx.fail(
      'bad-request',
      `Google Flow frames take at most ${slots.length} images (Start, End).`,
      {
        given: files.length,
      },
    );
  }
  for (const [index, file] of files.entries()) {
    const slot = slots[index];
    if (!slot) break;
    const chip = slot.querySelector<HTMLElement>('button') ?? slot;
    const inputsBefore = new Set(queryAll<HTMLInputElement>(document, 'input[type="file"]'));
    ctx.click(chip);
    const upload = await ctx.waitFor(findUploadButton, {
      timeoutMs: budgetRemaining(ctx, STEP_TIMEOUT_MS),
    });
    if (!upload) ctx.fail('selector-missing', 'Google Flow frame picker has no "Upload media".');
    ctx.click(upload);
    const input = await ctx.waitFor(
      () => {
        const inputs = queryAll<HTMLInputElement>(document, 'input[type="file"]');
        return inputs.find((el) => !inputsBefore.has(el)) ?? inputs.at(-1) ?? null;
      },
      { timeoutMs: budgetRemaining(ctx, STEP_TIMEOUT_MS) },
    );
    if (!input) ctx.fail('selector-missing', 'Google Flow frame picker gave no file input.');
    injectFilesIntoInput(ctx, input, [file], 'Google Flow');
    const name = normalizeForCompare(file.name);
    const settled = () => (findConsentDialog() ? 'consent' : isSlotFilled(slot) ? 'filled' : null);
    let outcome = await ctx.waitFor(() => settled() ?? (findAsset(name) ? 'listed' : null), {
      timeoutMs: budgetRemaining(ctx, FILL_TIMEOUT_MS),
    });
    if (outcome === 'listed') {
      // A row still uploading may ignore the click, so it is clicked until it is selected.
      const add = await ctx.waitFor(
        () => {
          const asset = findAsset(name);
          if (asset && !isActive(asset)) ctx.click(asset);
          return findAddToPrompt(name);
        },
        { timeoutMs: budgetRemaining(ctx, FILL_TIMEOUT_MS) },
      );
      if (add) ctx.click(add);
      outcome = await ctx.waitFor(settled, { timeoutMs: budgetRemaining(ctx, STEP_TIMEOUT_MS) });
    }
    if (outcome === 'consent') {
      ctx.fail(
        'permission-missing',
        'Google Flow asks the person to agree to its image-rights notice ("Rights to use this image") once: agree in the page, then run again.',
      );
    }
    if (outcome !== 'filled') {
      ctx.fail('attachment-rejected', `Google Flow did not take ${file.name} as a frame.`, {
        slot: index === 0 ? 'start' : 'end',
      });
    }
  }
  // Each upload also lands in the project grid with a loading percentage, which
  // reads as a generation in progress; send refuses until those tiles settle.
  await ctx.waitFor(() => (hasFlowGeneratingBusy() ? null : true), {
    timeoutMs: budgetRemaining(ctx, SETTLE_TIMEOUT_MS),
  });
}

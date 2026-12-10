/**
 * Switch the model through AI Studio's picker (`ms-model-carousel` in a
 * dialog): search for the id, click the row whose `.model-subtitle` is it.
 * A new chat gets its model from the URL instead (`conversation.open`).
 */
import { isRendered, normalizeForCompare, pressEscape, queryAll } from '../../shared/domUtils';
import { budgetRemaining, type OpContext } from '../../shared/opContext';
import { setFieldValue } from '../../shared/siteHelpers';
import { findAiStudioModelCard, readAiStudioModel } from '../pageReaders';

const PICKER_TIMEOUT_MS = 6_000;
const ROW_TIMEOUT_MS = 4_000;
const APPLY_TIMEOUT_MS = 8_000;

function findCarousel(): HTMLElement | null {
  return queryAll<HTMLElement>(document, 'ms-model-carousel').find(isRendered) ?? null;
}

function rowId(row: Element): string {
  return normalizeForCompare(row.querySelector('.model-subtitle')?.textContent ?? '');
}

/** Paid-only rows carry a "Paid" badge. */
function isPaidRow(row: Element): boolean {
  return (
    queryAll<Element>(row, 'ms-badge, .badge').some(
      (badge) => normalizeForCompare(badge.textContent ?? '') === 'Paid',
    ) || /(?:^|[^A-Za-z])Paid(?![a-z])/.test(row.textContent ?? '')
  );
}

async function closePicker(ctx: OpContext): Promise<void> {
  const close = queryAll<HTMLElement>(
    document,
    'mat-dialog-container [data-test-close-button]',
  ).find(isRendered);
  if (close) ctx.click(close);
  else pressEscape(document);
  await ctx.waitFor(() => (findCarousel() ? null : true), {
    timeoutMs: budgetRemaining(ctx, 1_500),
  });
}

/** Select `modelId` in the picker; refuses with the ids it lists when the id is not there. */
export async function pickAiStudioModel(ctx: OpContext, modelId: string): Promise<void> {
  const card = findAiStudioModelCard();
  if (!card) return ctx.fail('selector-missing', 'The AI Studio model card was not found.');
  ctx.click(card);
  const carousel = await ctx.waitFor(findCarousel, {
    timeoutMs: budgetRemaining(ctx, PICKER_TIMEOUT_MS),
  });
  if (!carousel) return ctx.fail('menu-not-found', 'The AI Studio model picker did not open.');
  const search = carousel.querySelector<HTMLInputElement>('input[aria-label="Search"], input');
  if (search) setFieldValue(ctx, search, modelId);
  const row = await ctx.waitFor(
    () =>
      queryAll<HTMLElement>(carousel, 'ms-model-carousel-row').find(
        (el) => isRendered(el) && rowId(el) === modelId,
      ) ?? null,
    { timeoutMs: budgetRemaining(ctx, ROW_TIMEOUT_MS) },
  );
  if (!row) {
    const available = queryAll<HTMLElement>(carousel, 'ms-model-carousel-row').map(rowId);
    await closePicker(ctx);
    return ctx.fail('model-not-found', `AI Studio lists no model "${modelId}".`, { available });
  }
  if (isPaidRow(row)) {
    await closePicker(ctx);
    return ctx.fail('account-blocked', `AI Studio marks "${modelId}" as paid; pick it by hand.`);
  }
  ctx.click(row.querySelector<HTMLElement>('button.content-button, button') ?? row);
  const applied = await ctx.waitFor(() => (readAiStudioModel()?.id === modelId ? true : null), {
    timeoutMs: budgetRemaining(ctx, APPLY_TIMEOUT_MS),
  });
  if (findCarousel()) await closePicker(ctx);
  if (!applied) {
    ctx.fail('unverified', `AI Studio did not switch to "${modelId}".`, {
      shown: readAiStudioModel()?.id ?? null,
    });
  }
}

/**
 * Flow's video "Length" slider (December 2026): an `input[type=range]` whose
 * steps are seconds above an offset only the header shows ("8 Sec" at step 5).
 * The offset is read from the header, the step set, and the header checked.
 */
import { isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { setFieldValue } from '../../shared/siteHelpers';

const SETTLE_TIMEOUT_MS = 3_000;

export type LengthOutcome =
  | { readonly ok: true; readonly slider: HTMLInputElement }
  /** `range` ("3s-15s") when a slider is there and its header readable. */
  | { readonly ok: false; readonly range: string | null };

function findLengthSlider(surface: HTMLElement): HTMLInputElement | null {
  return (
    queryAll<HTMLInputElement>(surface, 'input[type="range"]').find(
      (input) =>
        /length|duration|时长|长度/i.test(input.getAttribute('aria-label') ?? '') ||
        input.closest('.duration-slider, mat-slider') !== null,
    ) ?? null
  );
}

function headerSeconds(surface: HTMLElement): number | null {
  const header = queryAll<HTMLElement>(
    surface,
    '.duration-slider-value, .duration-slider-header',
  ).find(isRendered);
  const match = /(\d+)\s*(?:sec|s|秒)/i.exec(normalizeForCompare(header?.textContent ?? ''));
  return match ? Number(match[1]) : null;
}

/** Seconds the slider allows, from its range and the header's offset; null when unreadable. */
function sliderSeconds(surface: HTMLElement, slider: HTMLInputElement) {
  const shown = headerSeconds(surface);
  if (shown === null) return null;
  const offset = shown - Number(slider.value);
  return { offset, min: offset + Number(slider.min || 0), max: offset + Number(slider.max || 0) };
}

async function moveSlider(
  ctx: SiteOpContext['ctx'],
  surface: HTMLElement,
  slider: HTMLInputElement,
  seconds: number,
): Promise<boolean> {
  const range = sliderSeconds(surface, slider);
  if (!range || seconds < range.min || seconds > range.max) return false;
  if (headerSeconds(surface) === seconds) return true;
  setFieldValue(ctx, slider, String(seconds - range.offset));
  const settled = await ctx.waitFor(() => (headerSeconds(surface) === seconds ? true : null), {
    timeoutMs: budgetRemaining(ctx, SETTLE_TIMEOUT_MS),
  });
  return settled === true;
}

/** Moves the popover's Length slider to `seconds`; ok once the header shows them. */
export async function slideLength(
  ctx: SiteOpContext['ctx'],
  surface: HTMLElement,
  seconds: number | null,
): Promise<LengthOutcome> {
  const slider = findLengthSlider(surface);
  if (!slider) return { ok: false, range: null };
  if (seconds !== null && (await moveSlider(ctx, surface, slider, seconds))) {
    return { ok: true, slider };
  }
  const range = sliderSeconds(surface, slider);
  return { ok: false, range: range ? `${range.min}s-${range.max}s` : null };
}

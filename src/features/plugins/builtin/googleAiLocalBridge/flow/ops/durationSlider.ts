/**
 * Flow's video "Length" slider (December 2026): an `input[type=range]` whose
 * steps are seconds above an offset only the header shows ("8 Sec" at step 5).
 * The offset is read from the header, the step set, and the header checked.
 */
import { isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';

const SETTLE_TIMEOUT_MS = 3_000;

export function findDurationSlider(surface: HTMLElement): HTMLInputElement | null {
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
export function sliderSeconds(surface: HTMLElement, slider: HTMLInputElement) {
  const shown = headerSeconds(surface);
  if (shown === null) return null;
  const offset = shown - Number(slider.value);
  return { offset, min: offset + Number(slider.min || 0), max: offset + Number(slider.max || 0) };
}

/** Moves the slider to `seconds`; true when the header then shows it. */
export async function setDurationSlider(
  ctx: SiteOpContext['ctx'],
  surface: HTMLElement,
  slider: HTMLInputElement,
  seconds: number,
): Promise<boolean> {
  const range = sliderSeconds(surface, slider);
  if (!range || seconds < range.min || seconds > range.max) return false;
  if (headerSeconds(surface) === seconds) return true;
  ctx.guard();
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setValue?.call(slider, String(seconds - range.offset));
  ctx.dispatch(slider, new Event('input', { bubbles: true }));
  ctx.dispatch(slider, new Event('change', { bubbles: true }));
  const settled = await ctx.waitFor(() => (headerSeconds(surface) === seconds ? true : null), {
    timeoutMs: budgetRemaining(ctx, SETTLE_TIMEOUT_MS),
  });
  return settled === true;
}

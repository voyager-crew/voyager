/**
 * The run settings panel (`ms-run-settings`): Material selects, radio
 * toggles, number fields and switches, each driven by a click and checked
 * afterwards. Choices are compared as slugs: "Extra High" is `extra-high`,
 * "Images & text" is `images-and-text`.
 */
import {
  isEnabledButton,
  isRendered,
  normalizeForCompare,
  pressEscape,
  queryAll,
} from '../shared/domUtils';
import { budgetRemaining, type OpContext } from '../shared/opContext';
import { buttonLabelText, cleanTextWithoutIcons } from '../shared/siteHelpers';

const PANEL_TIMEOUT_MS = 5_000;
const OVERLAY_TIMEOUT_MS = 4_000;

export function slugOf(text: string): string {
  return normalizeForCompare(text)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9:]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function findRunSettings(): HTMLElement | null {
  return queryAll<HTMLElement>(document, 'ms-run-settings').find(isRendered) ?? null;
}

/** The panel, opened from its header button when it is collapsed. */
export async function ensureRunSettings(ctx: OpContext): Promise<HTMLElement> {
  const open = findRunSettings();
  if (open) return open;
  const toggle = queryAll<HTMLElement>(document, 'button[aria-label]').find(
    (button) =>
      isRendered(button) &&
      /run settings/i.test(button.getAttribute('aria-label') ?? '') &&
      !/close/i.test(button.getAttribute('aria-label') ?? ''),
  );
  if (!toggle) return ctx.fail('selector-missing', 'AI Studio run settings were not found.');
  ctx.click(toggle);
  const panel = await ctx.waitFor(findRunSettings, {
    timeoutMs: budgetRemaining(ctx, PANEL_TIMEOUT_MS),
  });
  return panel ?? ctx.fail('selector-missing', 'AI Studio run settings did not open.');
}

export function findMatSelect(root: ParentNode, label: RegExp): HTMLElement | null {
  return (
    queryAll<HTMLElement>(root, 'mat-select[aria-label]').find(
      (select) => isRendered(select) && label.test(select.getAttribute('aria-label') ?? ''),
    ) ?? null
  );
}

export function readMatSelectValue(select: Element): string {
  const value = select.querySelector('.mat-mdc-select-value-text, .mat-mdc-select-value');
  return normalizeForCompare(value?.textContent ?? select.textContent ?? '');
}

function overlayOptions(): HTMLElement[] {
  return queryAll<HTMLElement>(
    document,
    '.cdk-overlay-container mat-option, .cdk-overlay-container [role="option"]',
  ).filter(isRendered);
}

async function closeOverlay(ctx: OpContext): Promise<void> {
  if (overlayOptions().length === 0) return;
  const backdrop = queryAll<HTMLElement>(document, '.cdk-overlay-backdrop').find(isRendered);
  if (backdrop) ctx.click(backdrop);
  else pressEscape(document);
  await ctx.waitFor(() => (overlayOptions().length === 0 ? true : null), {
    timeoutMs: budgetRemaining(ctx, 1_500),
  });
}

/**
 * Choose the option whose slug is `wanted` in a Material select; refuses with
 * the options it offers when none is. Returns whether the choice changed.
 */
export async function pickMatSelect(
  ctx: OpContext,
  select: HTMLElement,
  wanted: string,
  what: string,
): Promise<boolean> {
  const target = slugOf(wanted);
  if (slugOf(readMatSelectValue(select)) === target) return false;
  if (select.getAttribute('aria-disabled') === 'true') {
    return ctx.fail('bad-request', `AI Studio does not let ${what} change for this model.`, {
      current: readMatSelectValue(select),
    });
  }
  ctx.click(select);
  const options = await ctx.waitFor(() => (overlayOptions().length > 0 ? overlayOptions() : null), {
    timeoutMs: budgetRemaining(ctx, OVERLAY_TIMEOUT_MS),
  });
  if (!options) return ctx.fail('menu-not-found', `AI Studio's ${what} menu did not open.`);
  const option = options.find((el) => slugOf(cleanTextWithoutIcons(el)) === target);
  if (!option || option.getAttribute('aria-disabled') === 'true') {
    const available = options.map((el) => cleanTextWithoutIcons(el));
    await closeOverlay(ctx);
    return ctx.fail('bad-request', `AI Studio offers no ${what} "${wanted}".`, { available });
  }
  ctx.click(option);
  await ctx.waitFor(() => (overlayOptions().length === 0 ? true : null), {
    timeoutMs: budgetRemaining(ctx, 1_500),
  });
  await closeOverlay(ctx);
  const applied = await ctx.waitFor(
    () => (slugOf(readMatSelectValue(select)) === target ? true : null),
    { timeoutMs: budgetRemaining(ctx, 1_500) },
  );
  if (!applied) {
    ctx.fail('unverified', `AI Studio did not take the ${what} "${wanted}".`, {
      shown: readMatSelectValue(select),
    });
  }
  return true;
}

/** A settings row by its heading ("Output format", "Background"). */
export function findSettingsItem(root: ParentNode, title: RegExp): HTMLElement | null {
  for (const heading of queryAll<HTMLElement>(root, 'h3')) {
    if (!title.test(normalizeForCompare(heading.textContent ?? ''))) continue;
    const item = heading.closest<HTMLElement>('[class*="settings-item"], [data-test-id]');
    if (item && isRendered(item)) return item;
  }
  return null;
}

function radioSlug(radio: Element): string {
  return slugOf(radio.querySelector('.toggle-label')?.textContent ?? buttonLabelText(radio));
}

/** Click the radio whose label slug or `data-value` is `wanted`; refuses with the choices it has. */
export async function pickRadio(
  ctx: OpContext,
  group: ParentNode,
  wanted: string,
  what: string,
): Promise<boolean> {
  const target = slugOf(wanted);
  const radios = queryAll<HTMLElement>(group, 'button[role="radio"]').filter(isRendered);
  const radio = radios.find(
    (el) => radioSlug(el) === target || el.getAttribute('data-value') === wanted,
  );
  if (!radio || !isEnabledButton(radio)) {
    return ctx.fail('bad-request', `AI Studio offers no ${what} "${wanted}".`, {
      available: radios.map(radioSlug),
    });
  }
  if (radio.getAttribute('aria-checked') === 'true') return false;
  ctx.click(radio);
  const applied = await ctx.waitFor(
    () => (radio.getAttribute('aria-checked') === 'true' ? true : null),
    { timeoutMs: budgetRemaining(ctx, 1_500) },
  );
  if (!applied) ctx.fail('unverified', `AI Studio did not take the ${what} "${wanted}".`);
  return true;
}

/** Set a text or number field the way typing does, so Angular's form sees it. */
export function setFieldValue(
  ctx: OpContext,
  field: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const proto =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  ctx.guard();
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(field, value);
  else field.value = value;
  ctx.dispatch(field, new Event('input', { bubbles: true }));
  ctx.dispatch(field, new Event('change', { bubbles: true }));
}

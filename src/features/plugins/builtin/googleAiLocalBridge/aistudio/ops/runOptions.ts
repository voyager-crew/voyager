/**
 * `model.select` options on AI Studio's run settings. Each one must find its
 * control: a setting this model does not show fails `bad-request` instead of
 * being skipped, so a run never goes out with settings it was not asked for.
 */
import type { ModelSelectOptions } from '@/features/bridge/protocol';

import { isRendered, queryAll } from '../../shared/domUtils';
import { budgetRemaining, type OpContext } from '../../shared/opContext';
import { setFieldValue } from '../../shared/siteHelpers';
import {
  findMatSelect,
  findSettingsItem,
  pickMatSelect,
  pickRadio,
  slugOf,
} from '../settingsControls';

const DIALOG_TIMEOUT_MS = 5_000;

function missing(ctx: OpContext, what: string): never {
  return ctx.fail('bad-request', `AI Studio shows no ${what} setting for this model.`, {
    setting: what,
  });
}

async function setDuration(ctx: OpContext, panel: HTMLElement, value: string): Promise<boolean> {
  const seconds = /^(\d{1,3})\s*s?$/i.exec(value.trim())?.[1];
  if (!seconds) return ctx.fail('bad-request', `Duration must be whole seconds (got ${value}).`);
  const field =
    queryAll<HTMLInputElement>(panel, 'input[role="spinbutton"][aria-label*="duration" i]').find(
      isRendered,
    ) ??
    queryAll<HTMLInputElement>(panel, 'input[type="range"][aria-label*="duration" i]').find(
      (el) => el.isConnected,
    );
  if (!field) return missing(ctx, 'duration');
  const min = Number(field.min || '0');
  const max = Number(field.max || '0');
  const wanted = Number(seconds);
  if (field.max && (wanted < min || wanted > max)) {
    return ctx.fail('bad-request', `AI Studio takes a duration from ${min} to ${max} seconds.`);
  }
  if (field.value === seconds) return false;
  setFieldValue(ctx, field, seconds);
  if (field.value !== seconds) ctx.fail('unverified', 'AI Studio did not take the duration.');
  return true;
}

async function setCount(ctx: OpContext, panel: HTMLElement, count: number): Promise<boolean> {
  const select = findMatSelect(panel, /number of|count|candidate/i);
  if (select) return pickMatSelect(ctx, select, String(count), 'count');
  const field = queryAll<HTMLInputElement>(panel, 'input[role="spinbutton"]').find(
    (el) =>
      isRendered(el) && /number of|count|candidate/i.test(el.getAttribute('aria-label') ?? ''),
  );
  if (!field) return missing(ctx, 'count');
  if (field.value === String(count)) return false;
  setFieldValue(ctx, field, String(count));
  return true;
}

async function setSystemInstruction(
  ctx: OpContext,
  panel: HTMLElement,
  text: string,
): Promise<boolean> {
  const card = panel.querySelector<HTMLElement>('[data-test-system-instructions-card]');
  if (!card || !isRendered(card)) return missing(ctx, 'system instructions');
  if (card.getAttribute('aria-disabled') === 'true' || card.hasAttribute('disabled')) {
    return ctx.fail('bad-request', 'AI Studio turns system instructions off for this model.');
  }
  ctx.click(card);
  const field = await ctx.waitFor(
    () =>
      queryAll<HTMLTextAreaElement>(document, 'textarea[aria-label="System instructions"]').find(
        isRendered,
      ) ?? null,
    { timeoutMs: budgetRemaining(ctx, DIALOG_TIMEOUT_MS) },
  );
  if (!field) return ctx.fail('menu-not-found', 'The system instructions panel did not open.');
  const changed = field.value !== text;
  if (changed) setFieldValue(ctx, field, text);
  const close = field
    .closest('mat-dialog-container')
    ?.querySelector<HTMLElement>('[data-test-close-button]');
  if (close) ctx.click(close);
  if (field.value !== text)
    ctx.fail('unverified', 'AI Studio did not take the system instructions.');
  return changed;
}

/** Apply every option given; returns the names of those that changed something. */
export async function applyAiStudioOptions(
  ctx: OpContext,
  panel: HTMLElement,
  options: ModelSelectOptions,
): Promise<string[]> {
  for (const unsupported of [
    'mediaMode',
    'videoType',
    'agentMode',
    'ghostwriter',
    'producer',
  ] as const) {
    if (options[unsupported] !== undefined) {
      ctx.fail('bad-request', `AI Studio has no ${unsupported} setting.`, { option: unsupported });
    }
  }
  const changed: string[] = [];
  const note = (name: string, did: boolean) => {
    if (did) changed.push(name);
  };
  if (options.systemInstruction !== undefined) {
    note('systemInstruction', await setSystemInstruction(ctx, panel, options.systemInstruction));
  }
  if (options.aspectRatio !== undefined) {
    const select = findMatSelect(panel, /^aspect ratio$/i) ?? missing(ctx, 'aspect ratio');
    note('aspectRatio', await pickMatSelect(ctx, select, options.aspectRatio, 'aspect ratio'));
  }
  if (options.resolution !== undefined) {
    const select = findMatSelect(panel, /resolution/i) ?? missing(ctx, 'resolution');
    note('resolution', await pickMatSelect(ctx, select, options.resolution, 'resolution'));
  }
  if (options.duration !== undefined) {
    note('duration', await setDuration(ctx, panel, options.duration));
  }
  if (options.count !== undefined) note('count', await setCount(ctx, panel, options.count));
  if (options.outputFormat !== undefined) {
    const item = findSettingsItem(panel, /^output format$/i) ?? missing(ctx, 'output format');
    note('outputFormat', await pickRadio(ctx, item, slugOf(options.outputFormat), 'output format'));
  }
  if (options.background !== undefined) {
    const group =
      panel.querySelector<HTMLElement>('[data-test-id="imageBackgroundToggle"]') ??
      findSettingsItem(panel, /^background$/i) ??
      missing(ctx, 'background');
    note('background', await pickRadio(ctx, group, options.background, 'background'));
  }
  return changed;
}

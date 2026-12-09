/**
 * `model.inspect`, `model.select`, and `tools.select` for Flow Music (`www.flowmusic.app`),
 * driving `button[aria-label="Chat settings"]`.
 */
import type {
  ModelInspectResult,
  ModelSelectParams,
  ModelSelectResult,
  ToolsSelectParams,
  ToolsSelectResult,
} from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, pressEscape, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText } from '../../shared/siteHelpers';
import { findFlowMusicSettingsButton } from '../pageReaders';

const MENU_TIMEOUT_MS = 5_000;

function findSettingsSurface(): HTMLElement | null {
  return (
    queryAll<HTMLElement>(
      document,
      '[role="menu"], [role="dialog"], [role="listbox"], .chat-settings-popover, .settings-menu',
    ).find(isRendered) ?? null
  );
}

function surfaceItems(surface: HTMLElement): HTMLElement[] {
  return queryAll<HTMLElement>(
    surface,
    '[role="menuitemradio"], [role="menuitemcheckbox"], [role="menuitem"], [role="switch"], [role="option"], button',
  ).filter(isRendered);
}

function surfaceToolItems(surface: HTMLElement): HTMLElement[] {
  return queryAll<HTMLElement>(
    surface,
    '[role="menuitemcheckbox"], [role="switch"], [data-tool-id], button[aria-pressed]',
  ).filter(isRendered);
}

function isChecked(el: HTMLElement): boolean {
  return (
    el.getAttribute('aria-checked') === 'true' ||
    el.getAttribute('aria-pressed') === 'true' ||
    el.getAttribute('aria-selected') === 'true' ||
    el.classList.contains('active') ||
    el.classList.contains('selected')
  );
}

async function openSettings(
  ctx: SiteOpContext['ctx'],
  trigger: HTMLButtonElement,
): Promise<HTMLElement> {
  const existing = findSettingsSurface();
  if (existing) return existing;
  ctx.click(trigger);
  const opened = await ctx.waitFor(() => findSettingsSurface(), {
    timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
  });
  if (!opened) ctx.fail('menu-not-found', 'Flow Music Chat settings did not open.');
  return opened;
}

async function closeSettings(ctx: SiteOpContext['ctx'], trigger: HTMLButtonElement): Promise<void> {
  if (!findSettingsSurface()) return;
  pressEscape(document);
  const closed = await ctx.waitFor(() => (findSettingsSurface() ? null : true), {
    timeoutMs: budgetRemaining(ctx, 1_500),
  });
  if (!closed && isRendered(trigger)) {
    ctx.click(trigger);
    await ctx.waitFor(() => (findSettingsSurface() ? null : true), {
      timeoutMs: budgetRemaining(ctx, 1_500),
    });
  }
}

export async function runFlowMusicModelInspect(): Promise<ModelInspectResult> {
  const trigger = findFlowMusicSettingsButton();
  return {
    triggerText: trigger
      ? normalizeForCompare(trigger.textContent ?? '') || buttonLabelText(trigger)
      : '',
    triggerEffortAttr: null,
    triggerExpanded: trigger?.getAttribute('aria-expanded') === 'true',
    mode: 'chat',
  };
}

export async function runFlowMusicModelSelect(
  { ctx }: SiteOpContext,
  params: ModelSelectParams,
): Promise<ModelSelectResult> {
  const trigger = findFlowMusicSettingsButton();
  if (!trigger) {
    return ctx.fail('selector-missing', 'Flow Music Chat settings button was not found.');
  }
  const surface = await openSettings(ctx, trigger);
  const items = surfaceItems(surface);
  const query = ('preset' in params.target ? params.target.preset : params.target.model)
    .trim()
    .toLowerCase();

  const previousItem = items.find(isChecked);
  const previous = {
    modelId: previousItem?.getAttribute('data-model-id') ?? null,
    modelLabel: previousItem ? buttonLabelText(previousItem) : buttonLabelText(trigger),
    effortIndex: null,
    effortMax: null,
  };

  const isCurrent = query === 'current';
  const match = isCurrent
    ? (previousItem ?? null)
    : (items.find((el) => {
        const label = buttonLabelText(el).toLowerCase();
        const id = (
          el.getAttribute('data-model-id') ??
          el.getAttribute('data-value') ??
          ''
        ).toLowerCase();
        return label === query || label.includes(query) || id.includes(query);
      }) ?? null);
  if (!isCurrent && !match) {
    await closeSettings(ctx, trigger);
    return ctx.fail('model-not-found', `Model "${query}" was not found in Flow Music settings.`, {
      available: items.map(buttonLabelText),
    });
  }

  let changed = false;
  if (!isCurrent && match && !isChecked(match)) {
    ctx.click(match);
    changed = true;
  }

  if (params.options?.duration) {
    const dur = params.options.duration.trim().toLowerCase();
    const durOpt = items.find((el) => buttonLabelText(el).toLowerCase().includes(dur));
    if (durOpt && !isChecked(durOpt)) {
      ctx.click(durOpt);
      changed = true;
    }
  }

  const label =
    (match ? buttonLabelText(match) : '') ||
    normalizeForCompare(trigger.textContent ?? '') ||
    buttonLabelText(trigger);
  const modelId = match?.getAttribute('data-model-id') ?? match?.getAttribute('data-value') ?? null;
  await closeSettings(ctx, trigger);

  return {
    changed,
    ...(params.capturePrevious ? { previous } : {}),
    observed: { modelId, modelLabel: label, effortIndex: null, effortMax: null },
    evidence: { triggerText: normalizeForCompare(trigger.textContent ?? '') },
  };
}

export async function runFlowMusicToolsSelect(
  { ctx }: SiteOpContext,
  params: ToolsSelectParams,
): Promise<ToolsSelectResult> {
  const trigger = findFlowMusicSettingsButton();
  if (!trigger) {
    return ctx.fail('selector-missing', 'Flow Music Chat settings button was not found.');
  }
  const surface = await openSettings(ctx, trigger);
  const items = surfaceToolItems(surface);
  const available = items.map((el) => buttonLabelText(el).toLowerCase()).filter(Boolean);
  const requested = [...new Set(params.tools.map((t) => t.trim().toLowerCase()))];

  const findForTool = (tool: string): HTMLElement | undefined =>
    items.find((el) => {
      const label = buttonLabelText(el).toLowerCase();
      const id = (el.getAttribute('data-tool-id') ?? '').toLowerCase();
      return label === tool || label.includes(tool) || id === tool;
    });

  const missing = requested.filter((t) => !findForTool(t));
  if (missing.length > 0) {
    await closeSettings(ctx, trigger);
    return ctx.fail(
      'menu-not-found',
      `Requested Flow Music tool not found: ${missing.join(', ')}.`,
      {
        missing,
        available,
      },
    );
  }

  let changed = false;
  if (params.exclusive) {
    for (const el of items) {
      const label = buttonLabelText(el).toLowerCase();
      const keep = requested.some((t) => label === t || label.includes(t));
      if (!keep && isChecked(el)) {
        ctx.click(el);
        changed = true;
      }
    }
  }
  for (const tool of requested) {
    const el = findForTool(tool);
    if (el && !isChecked(el)) {
      ctx.click(el);
      changed = true;
    }
  }

  const active = items.filter(isChecked).map((el) => buttonLabelText(el).toLowerCase());
  await closeSettings(ctx, trigger);

  return {
    requested,
    active,
    available,
    changed,
    evidence: { count: available.length },
  };
}

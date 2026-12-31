/**
 * `model.inspect` & `model.select` for Gemini Web (`gemini.google.com`).
 * Grounded on `bard-mode-switcher` / `button[data-test-id="bard-mode-menu-button"]`
 * and `gem-menu-item[role="menuitemradio"]` models. Thinking-level rows are
 * not always radio items: the `思考等级` / `Thinking level` submenu can render
 * them as plain `gem-menu-item[role="menuitem"]` rows (#1263).
 */
import { getBundledGeminiSelectorView, getGeminiSelectorView } from '@/core/gemini/selectors';
import type {
  ModelInspectResult,
  ModelSelectParams,
  ModelSelectResult,
  ModelSelection,
} from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, pressEscape, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { cleanTextWithoutIcons } from '../../shared/siteHelpers';
import {
  createGeminiOverlayMenuReader,
  type GeminiOverlayMenuReader,
  findGeminiModeButtons,
  readGeminiMode,
} from '../pageReaders';
import { createComposerExpander } from './collapsedComposer';

const MENU_TIMEOUT_MS = 10_000;
const RECLICK_INTERVAL_MS = 700;
const THINKING_SUBMENU_PATTERN = /思考等级|thinking\s*level/i;

const THINKING_PATTERNS: readonly { index: number; pattern: RegExp }[] = [
  { index: 0, pattern: /^(?:低|low)(?:\s|$)/i },
  { index: 1, pattern: /^(?:中|medium)(?:\s|$)/i },
  { index: 2, pattern: /^(?:高|high)(?:\s|$)/i },
];

const PRESET_TO_QUERY: Readonly<Record<string, { model: string; thinking?: string }>> = {
  auto: { model: 'auto' },
  fast: { model: 'flash' },
  flash: { model: 'flash' },
  thinking: { model: 'thinking' },
  pro: { model: 'pro' },
  hydrogen: { model: 'hydrogen' },
  neon: { model: 'neon' },
  carbon: { model: 'carbon' },
};

// `modelPicker.trigger` includes a generic Angular menu trigger that also matches
// Tools, upload and Settings and help, and a remote override can add more. Every
// match must prove it is the picker, with evidence that holds in every UI language.
const PICKER_TEST_IDS = new Set(['bard-mode-menu-button', 'model-selector']);
const PICKER_CLASSES = ['input-area-switch', 'input-area-switch-label'];
const MODEL_OPTION_TEST_ID = 'bard-mode-option';

function safeHas(root: Element, selector: string): boolean {
  try {
    return root.querySelector(selector) !== null;
  } catch {
    return false;
  }
}

function isModelItem(item: Element): boolean {
  return (item.getAttribute('data-test-id') ?? '').startsWith(MODEL_OPTION_TEST_ID);
}

/** The picker's own ids, host or class, or an `aria-controls` menu that lists models. */
function isProvenModelPickerTrigger(btn: HTMLButtonElement, match: HTMLElement): boolean {
  if (
    PICKER_TEST_IDS.has(btn.getAttribute('data-test-id') ?? '') ||
    btn.closest('bard-mode-switcher') !== null ||
    PICKER_CLASSES.some((name) => btn.classList.contains(name) || match.classList.contains(name))
  ) {
    return true;
  }
  const menuId = btn.getAttribute('aria-controls');
  const menu = menuId ? btn.ownerDocument.getElementById(menuId) : null;
  if (!menu) return false;
  // Bundled, never remote: a remote override must not be able to forge the proof.
  const modelIdItem = getBundledGeminiSelectorView().profiles['modelPicker.modelIdItem'].join(', ');
  return (
    (menu.getAttribute('role') === 'menu' || menu.querySelector('[role="menu"]') !== null) &&
    ((!!modelIdItem && safeHas(menu, modelIdItem)) ||
      Array.from(menu.querySelectorAll('[data-test-id]')).some(isModelItem))
  );
}

function findPickerTrigger(): HTMLButtonElement | null {
  const selectors = [
    ...getGeminiSelectorView().profiles['modelPicker.trigger'],
    'bard-mode-switcher button',
  ];
  for (const selector of selectors) {
    for (const el of queryAll<HTMLElement>(document, selector)) {
      const btn = el.closest('button') ?? el;
      if (
        btn instanceof HTMLButtonElement &&
        isRendered(btn) &&
        isProvenModelPickerTrigger(btn, el)
      ) {
        return btn;
      }
    }
  }
  return null;
}

function visibleMenuItems(
  readMenu: GeminiOverlayMenuReader,
  trigger = findPickerTrigger(),
): HTMLElement[] {
  return readMenu('[role="menuitemradio"]', trigger);
}

/**
 * Thinking-level rows through the `modelPicker.thinkingItems` selector
 * profile — the same profile the default-model star reads — unioned with the
 * radio read and deduped by element. Reading only `[role="menuitemradio"]`
 * missed the submenu's `gem-menu-item[role="menuitem"]` rows, so
 * `model.select --thinking` timed out with `effort-unavailable` (#1263).
 * Model rows keep the radio read above; the profile also matches them, so
 * only rows labelled as a thinking level survive the filter.
 */
function visibleThinkingItems(
  readMenu: GeminiOverlayMenuReader,
  trigger = findPickerTrigger(),
): HTMLElement[] {
  const profile = getGeminiSelectorView().profiles['modelPicker.thinkingItems'].join(', ');
  const seen = new Set<HTMLElement>();
  const items: HTMLElement[] = [];
  for (const item of [
    ...(profile ? readMenu(profile, trigger) : []),
    ...readMenu('[role="menuitemradio"]', trigger),
  ]) {
    if (seen.has(item)) continue;
    seen.add(item);
    items.push(item);
  }
  // A row and a nested element can both match the profile; keep the row.
  return items.filter(
    (item) =>
      isThinkingItem(item) && !items.some((other) => other !== item && other.contains(item)),
  );
}

/** Radio rows carry `aria-checked`; plain `gem-menu-item` rows mark the pick with a class. */
function isItemSelected(item: HTMLElement): boolean {
  return item.getAttribute('aria-checked') === 'true' || item.classList.contains('selected');
}

function itemLabel(item: Element): string {
  const labelSelector = [
    ...getGeminiSelectorView().profiles['modelPicker.modelLabel'],
    '.title',
    '[data-test-id="mode-title"]',
  ].join(', ');
  const primary = item.querySelector(labelSelector);
  return cleanTextWithoutIcons(primary ?? item);
}

function isThinkingItem(item: Element): boolean {
  const label = itemLabel(item);
  return THINKING_PATTERNS.some(({ pattern }) => pattern.test(label));
}

function splitMenuItems(readMenu: GeminiOverlayMenuReader): {
  models: HTMLElement[];
  thinking: HTMLElement[];
} {
  const thinking = visibleThinkingItems(readMenu);
  const models = visibleMenuItems(readMenu).filter(
    (item) =>
      !isThinkingItem(item) &&
      (item.getAttribute('data-test-id')?.startsWith('bard-mode-option-') ||
        itemLabel(item) !== ''),
  );
  return { models, thinking };
}

function readCheckedIndex(items: readonly HTMLElement[]): number | null {
  const idx = items.findIndex(isItemSelected);
  return idx >= 0 ? idx : null;
}

function readSelectionSnapshot(
  readMenu: GeminiOverlayMenuReader,
  trigger: HTMLElement,
): ModelSelection {
  const { models, thinking } = splitMenuItems(readMenu);
  const selectedModel = models.find((item) => item.getAttribute('aria-checked') === 'true');
  const effortIndex = readCheckedIndex(thinking);
  return {
    modelId: selectedModel?.getAttribute('data-test-id') ?? null,
    modelLabel: selectedModel ? itemLabel(selectedModel) : cleanTextWithoutIcons(trigger),
    effortIndex,
    effortMax: thinking.length > 0 ? thinking.length - 1 : null,
  };
}

function matchesModel(item: HTMLElement, query: string): boolean {
  const q = query.trim().toLowerCase();
  const testId = (item.getAttribute('data-test-id') ?? '').toLowerCase();
  const slug = testId.replace(/^bard-mode-option-/, '');
  const label = itemLabel(item).toLowerCase();
  const fullText = normalizeForCompare(item.textContent ?? '').toLowerCase();
  if (q === 'auto' || q === '自动') {
    return slug === 'auto' || label === 'auto' || label === '自动' || label.includes('自动');
  }
  return (
    slug === q || slug.endsWith(`-${q}`) || label === q || label.includes(q) || fullText.includes(q)
  );
}

function resolveThinkingIndex(raw: string | number | undefined): number | null {
  if (typeof raw === 'number') return raw >= 0 && raw <= 2 ? raw : null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  const match = THINKING_PATTERNS.find(({ pattern }) => pattern.test(trimmed));
  return match ? match.index : null;
}

async function ensureMenuOpen(
  ctx: SiteOpContext['ctx'],
  trigger: HTMLButtonElement,
  readMenu: GeminiOverlayMenuReader,
): Promise<HTMLButtonElement> {
  const resolveLive = (): HTMLButtonElement => findPickerTrigger() ?? trigger;
  let live = resolveLive();
  if (visibleMenuItems(readMenu, live).length > 0) return live;
  let lastClickAt = Number.NEGATIVE_INFINITY;
  if (live.isConnected) {
    lastClickAt = ctx.now();
    ctx.click(live);
  }
  const opened = await ctx.waitFor(
    () => {
      live = resolveLive();
      if (visibleMenuItems(readMenu, live).length > 0) return live;
      if (!live.isConnected) return null;
      if (
        live.getAttribute('aria-expanded') !== 'true' &&
        ctx.now() - lastClickAt >= RECLICK_INTERVAL_MS
      ) {
        ctx.guard();
        lastClickAt = ctx.now();
        ctx.click(live);
      }
      return null;
    },
    { timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS), recheckMs: 300 },
  );
  if (!opened) {
    live = resolveLive();
    ctx.fail('menu-not-found', 'Gemini model picker menu did not open.', {
      triggerConnected: live.isConnected,
      expanded: live.getAttribute('aria-expanded'),
      controls: live.getAttribute('aria-controls'),
      menuCount: queryAll(document, '[role="menu"]').length,
      rawRadioCount: queryAll(document, '[role="menuitemradio"]').length,
    });
  }
  return opened;
}

async function ensureThinkingSubmenuOpen(
  ctx: SiteOpContext['ctx'],
  readMenu: GeminiOverlayMenuReader,
): Promise<void> {
  if (splitMenuItems(readMenu).thinking.length > 0) return;
  const submenuTrigger = readMenu('[role="menuitem"]', findPickerTrigger()).find((item) =>
    THINKING_SUBMENU_PATTERN.test(cleanTextWithoutIcons(item)),
  );
  if (!submenuTrigger) return;
  const target = submenuTrigger.querySelector<HTMLElement>('button') ?? submenuTrigger;
  readMenu.captureSubmenu(target);
  ctx.click(target);
  await ctx.waitFor(() => (splitMenuItems(readMenu).thinking.length > 0 ? true : null), {
    timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
  });
}

async function closeMenu(
  ctx: SiteOpContext['ctx'],
  trigger: HTMLButtonElement,
  readMenu: GeminiOverlayMenuReader,
): Promise<void> {
  if (visibleMenuItems(readMenu).length === 0) return;
  pressEscape(document);
  const closedByEsc = await ctx.waitFor(
    () => (visibleMenuItems(readMenu).length === 0 ? true : null),
    {
      timeoutMs: budgetRemaining(ctx, 1_500),
    },
  );
  const liveTrigger = findPickerTrigger() ?? trigger;
  if (!closedByEsc && isRendered(liveTrigger)) {
    ctx.click(liveTrigger);
    await ctx.waitFor(() => (visibleMenuItems(readMenu).length === 0 ? true : null), {
      timeoutMs: budgetRemaining(ctx, 1_500),
    });
  }
}

export async function runGeminiModelInspect(): Promise<ModelInspectResult> {
  const trigger = findPickerTrigger();
  return {
    triggerText: trigger ? cleanTextWithoutIcons(trigger) : '',
    triggerEffortAttr: trigger?.getAttribute('data-selected-thinking-level') ?? null,
    triggerExpanded: trigger?.getAttribute('aria-expanded') === 'true',
    mode: readGeminiMode(),
  };
}

export async function runGeminiModelSelect(
  { ctx }: SiteOpContext,
  params: ModelSelectParams,
): Promise<ModelSelectResult> {
  const target = params.target;
  const requestedMode = 'mode' in target ? target.mode : undefined;
  if (requestedMode && readGeminiMode() !== requestedMode) {
    const modeBtn = findGeminiModeButtons()[requestedMode];
    if (!modeBtn) {
      return ctx.fail('mode-unavailable', `Gemini ${requestedMode} mode button was not found.`);
    }
    ctx.click(modeBtn);
    const switched = await ctx.waitFor(() => (readGeminiMode() === requestedMode ? true : null), {
      timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
    });
    if (!switched) {
      return ctx.fail('mode-unavailable', `Gemini did not switch to ${requestedMode} mode.`);
    }
  }

  const expander = createComposerExpander(ctx);
  const trigger = await ctx.waitFor(expander.probe(findPickerTrigger), {
    timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
  });
  if (!trigger) {
    return ctx.fail('selector-missing', 'Gemini model picker button was not found.');
  }
  await expander.settle();

  const readMenu = createGeminiOverlayMenuReader();
  let liveTrigger = await ensureMenuOpen(ctx, trigger, readMenu);
  const previous = readSelectionSnapshot(readMenu, liveTrigger);

  let modelQuery: string;
  let thinkingQuery: string | number | undefined;
  if ('preset' in target) {
    const mapped = PRESET_TO_QUERY[target.preset.toLowerCase()];
    modelQuery = mapped?.model ?? target.preset;
    thinkingQuery = mapped?.thinking;
  } else {
    modelQuery = target.model;
    thinkingQuery =
      target.thinking ??
      ('effort' in target ? target.effort : undefined) ??
      ('effortIndex' in target ? target.effortIndex : undefined);
  }

  const isCurrent = modelQuery.trim().toLowerCase() === 'current';
  const { models } = splitMenuItems(readMenu);
  const modelItem = isCurrent
    ? (models.find((item) => item.getAttribute('aria-checked') === 'true') ?? null)
    : (models.find((item) => matchesModel(item, modelQuery)) ?? null);
  if (!isCurrent && !modelItem) {
    await closeMenu(ctx, liveTrigger, readMenu);
    return ctx.fail('model-not-found', `Model "${modelQuery}" was not found in Gemini picker.`, {
      model: modelQuery,
      available: models.map(itemLabel),
    });
  }

  let changed = false;
  if (!isCurrent && modelItem && modelItem.getAttribute('aria-checked') !== 'true') {
    const targetId = modelItem.getAttribute('data-test-id');
    const targetLabel = itemLabel(modelItem);
    ctx.click(modelItem);
    changed = true;
    await ctx.waitFor(
      () => {
        const items = visibleMenuItems(readMenu);
        if (items.length === 0) return true;
        const checked = items.find((i) => i.getAttribute('aria-checked') === 'true');
        if (!checked) return null;
        return (targetId && checked.getAttribute('data-test-id') === targetId) ||
          itemLabel(checked) === targetLabel
          ? true
          : null;
      },
      { timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS) },
    );
  }

  let observedEffortMax = previous.effortMax;
  if (thinkingQuery !== undefined) {
    const desiredIdx = resolveThinkingIndex(thinkingQuery);
    if (desiredIdx === null) {
      await closeMenu(ctx, liveTrigger, readMenu);
      return ctx.fail(
        'effort-unavailable',
        `Unsupported thinking level "${String(thinkingQuery)}".`,
      );
    }
    liveTrigger = await ensureMenuOpen(ctx, liveTrigger, readMenu);
    await ensureThinkingSubmenuOpen(ctx, readMenu);
    const { thinking } = splitMenuItems(readMenu);
    if (thinking.length > 0) observedEffortMax = thinking.length - 1;
    const pattern = THINKING_PATTERNS[desiredIdx]?.pattern;
    const thinkingItem =
      thinking.find((item) => pattern?.test(itemLabel(item))) ?? thinking[desiredIdx];
    if (!thinkingItem) {
      await closeMenu(ctx, liveTrigger, readMenu);
      return ctx.fail(
        'effort-unavailable',
        'Thinking level options are unavailable for this model.',
        {
          requested: thinkingQuery,
        },
      );
    }
    if (!isItemSelected(thinkingItem)) {
      ctx.click(thinkingItem);
      changed = true;
      await ctx.waitFor(
        () =>
          visibleMenuItems(readMenu).length === 0 || isItemSelected(thinkingItem) ? true : null,
        { timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS) },
      );
    }
  }

  // Ensure snapshot is read while open if possible, then close menu cleanly.
  liveTrigger = findPickerTrigger() ?? liveTrigger;
  let observed: ModelSelection;
  if (visibleMenuItems(readMenu).length > 0) {
    observed = readSelectionSnapshot(readMenu, liveTrigger);
    await closeMenu(ctx, liveTrigger, readMenu);
  } else {
    observed = {
      modelId: modelItem?.getAttribute('data-test-id') ?? previous.modelId,
      modelLabel:
        cleanTextWithoutIcons(liveTrigger) ||
        (modelItem ? itemLabel(modelItem) : previous.modelLabel),
      effortIndex: resolveThinkingIndex(thinkingQuery) ?? previous.effortIndex,
      effortMax: observedEffortMax,
    };
  }

  liveTrigger = findPickerTrigger() ?? liveTrigger;
  return {
    changed,
    ...(params.capturePrevious ? { previous } : {}),
    observed,
    evidence: {
      triggerText: cleanTextWithoutIcons(liveTrigger),
      mode: readGeminiMode(),
    },
  };
}

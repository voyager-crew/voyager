/**
 * `tools.select` (leased) for Gemini Web (`gemini.google.com`):
 * opens `button[aria-label="上传和工具"]` (and English equivalents), toggles
 * top-level tools (`search`, `image`, `video`, `music`, `canvas`) and expands
 * `更多工具` / `More tools` submenu for `deep-research` & `learning`.
 */
import { getGeminiSelectorView } from '@/core/gemini/selectors';
import type { ToolsSelectParams, ToolsSelectResult } from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, pressEscape, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  findGeminiComposerField,
  createGeminiOverlayMenuReader,
  type GeminiOverlayMenuReader,
  geminiComposerRootOf,
} from '../pageReaders';
import { createComposerExpander } from './collapsedComposer';

const MENU_TIMEOUT_MS = 5_000;
// Covers a collapsed composer expanding; a hydrated page finds the trigger at once.
const TRIGGER_TIMEOUT_MS = 2_000;

const TOOL_SPECS: readonly { id: string; aliases: readonly string[]; pattern: RegExp }[] = [
  {
    id: 'search',
    aliases: ['google-search', 'google_search'],
    pattern: /在\s*google\s*上搜索|google\s*search/i,
  },
  {
    id: 'image',
    aliases: ['create-image', 'create_image'],
    pattern: /制作图片|生成图片|create\s*image/i,
  },
  {
    id: 'video',
    aliases: ['create-video', 'create_video'],
    pattern: /制作视频|生成视频|create\s*video/i,
  },
  {
    id: 'music',
    aliases: ['create-music', 'create_music'],
    pattern: /制作音乐|生成音乐|create\s*music/i,
  },
  { id: 'canvas', aliases: [], pattern: /\bcanvas\b/i },
  { id: 'deep-research', aliases: ['deep_research', 'deepresearch'], pattern: /deep\s*research/i },
  {
    id: 'learning',
    aliases: ['guided-learning', 'guided_learning'],
    pattern: /学习辅导|guided\s*learning|\blearning\b/i,
  },
];

const MORE_TOOLS_PATTERN = /更多工具|more\s*tools/i;

function canonicalToolId(raw: string): string {
  const norm = raw.trim().toLowerCase();
  for (const spec of TOOL_SPECS) {
    if (spec.id === norm || spec.aliases.includes(norm)) return spec.id;
  }
  return norm;
}

function classifyToolItem(label: string): string | null {
  for (const spec of TOOL_SPECS) {
    if (spec.pattern.test(label)) return spec.id;
  }
  return null;
}

function findToolsTrigger(): HTMLButtonElement | null {
  for (const selector of ['button[aria-label="上传和工具"]', 'simplified-input-menu button']) {
    for (const btn of queryAll<HTMLButtonElement>(document, selector)) {
      if (isRendered(btn)) return btn;
    }
  }
  const field = findGeminiComposerField();
  const root = field ? geminiComposerRootOf(field) : document;
  for (const btn of queryAll<HTMLButtonElement>(root, 'button')) {
    if (!isRendered(btn)) continue;
    const label = btn.getAttribute('aria-label') ?? '';
    if (/工具|upload|tool/i.test(label)) return btn;
  }
  return null;
}

function visibleMenuItems(readMenu: GeminiOverlayMenuReader): HTMLElement[] {
  const view = getGeminiSelectorView();
  const itemSelector = [
    ...view.profiles['modelPicker.thinkingItems'],
    '[role="menuitemcheckbox"]',
  ].join(', ');
  return readMenu(itemSelector, findToolsTrigger());
}

function visibleCheckboxes(readMenu: GeminiOverlayMenuReader): Map<string, HTMLElement> {
  const map = new Map<string, HTMLElement>();
  for (const item of visibleMenuItems(readMenu)) {
    const role = item.getAttribute('role');
    if (role && role !== 'menuitemcheckbox' && role !== 'menuitemradio') continue;
    const id = classifyToolItem(normalizeForCompare(item.textContent ?? ''));
    if (id && !map.has(id)) map.set(id, item);
  }
  return map;
}

function findMoreToolsTrigger(readMenu: GeminiOverlayMenuReader): HTMLElement | null {
  for (const item of visibleMenuItems(readMenu)) {
    const text = normalizeForCompare(item.textContent ?? '');
    if (MORE_TOOLS_PATTERN.test(text)) return item;
  }
  return null;
}

async function openMenu(
  ctx: SiteOpContext['ctx'],
  trigger: HTMLButtonElement,
  readMenu: GeminiOverlayMenuReader,
): Promise<void> {
  if (visibleMenuItems(readMenu).length > 0) return;
  ctx.click(trigger);
  const opened = await ctx.waitFor(() => (visibleMenuItems(readMenu).length > 0 ? true : null), {
    timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
  });
  if (!opened) ctx.fail('menu-not-found', 'Gemini upload and tools menu did not open.');
}

async function expandMoreTools(
  ctx: SiteOpContext['ctx'],
  readMenu: GeminiOverlayMenuReader,
): Promise<boolean> {
  const more = findMoreToolsTrigger(readMenu);
  if (!more) return false;
  const beforeSize = visibleCheckboxes(readMenu).size;
  readMenu.captureSubmenu(more);
  ctx.click(more);
  await ctx.waitFor(
    () => {
      const boxes = visibleCheckboxes(readMenu);
      return boxes.has('deep-research') || boxes.has('learning') || boxes.size > beforeSize
        ? true
        : null;
    },
    { timeoutMs: budgetRemaining(ctx, 2_500) },
  );
  return true;
}

async function closeMenu(
  ctx: SiteOpContext['ctx'],
  trigger: HTMLButtonElement,
  readMenu: GeminiOverlayMenuReader,
): Promise<void> {
  if (visibleMenuItems(readMenu).length === 0) return;
  pressEscape(document);
  const closed = await ctx.waitFor(() => (visibleMenuItems(readMenu).length === 0 ? true : null), {
    timeoutMs: budgetRemaining(ctx, 1_500),
  });
  if (!closed && isRendered(trigger)) {
    ctx.click(trigger);
    await ctx.waitFor(() => (visibleMenuItems(readMenu).length === 0 ? true : null), {
      timeoutMs: budgetRemaining(ctx, 1_500),
    });
  }
}

export async function runGeminiToolsSelect(
  { ctx }: SiteOpContext,
  params: ToolsSelectParams,
): Promise<ToolsSelectResult> {
  const expander = createComposerExpander(ctx);
  const trigger = await ctx.waitFor(expander.probe(findToolsTrigger), {
    timeoutMs: budgetRemaining(ctx, TRIGGER_TIMEOUT_MS),
  });
  if (!trigger)
    return ctx.fail('selector-missing', 'Gemini upload and tools trigger was not found.');
  await expander.settle();

  const readMenu = createGeminiOverlayMenuReader();
  const requested = [...new Set(params.tools.map(canonicalToolId))];
  await openMenu(ctx, trigger, readMenu);

  let boxes = visibleCheckboxes(readMenu);
  const needsSubmenu = params.exclusive === true || requested.some((tool) => !boxes.has(tool));
  if (needsSubmenu && (await expandMoreTools(ctx, readMenu))) {
    boxes = visibleCheckboxes(readMenu);
  }

  const available = [...boxes.keys()];
  const missing = requested.filter((tool) => !boxes.has(tool));
  if (missing.length > 0) {
    await closeMenu(ctx, trigger, readMenu);
    ctx.fail('menu-not-found', `Requested Gemini tool not found: ${missing.join(', ')}.`, {
      missing,
      available,
    });
  }

  let changed = false;
  const toggleItem = async (toolId: string, desired: boolean): Promise<void> => {
    await openMenu(ctx, trigger, readMenu);
    let current = visibleCheckboxes(readMenu).get(toolId);
    if (!current) {
      await expandMoreTools(ctx, readMenu);
      current = visibleCheckboxes(readMenu).get(toolId);
    }
    if (!current) return;
    const isChecked = current.getAttribute('aria-checked') === 'true';
    if (isChecked === desired) return;
    ctx.click(current);
    changed = true;
    await ctx.waitFor(
      () =>
        visibleMenuItems(readMenu).length === 0 ||
        current.getAttribute('aria-checked') === String(desired)
          ? true
          : null,
      { timeoutMs: budgetRemaining(ctx, 2_000) },
    );
  };

  if (params.exclusive) {
    for (const toolId of available) {
      if (!requested.includes(toolId)) await toggleItem(toolId, false);
    }
  }
  for (const toolId of requested) {
    await toggleItem(toolId, true);
  }

  await openMenu(ctx, trigger, readMenu);
  boxes = visibleCheckboxes(readMenu);
  if (requested.some((tool) => !boxes.has(tool))) await expandMoreTools(ctx, readMenu);
  boxes = visibleCheckboxes(readMenu);
  const active = [...boxes.entries()]
    .filter(([, el]) => el.getAttribute('aria-checked') === 'true')
    .map(([id]) => id);
  const finalAvailable = [...boxes.keys()];
  await closeMenu(ctx, trigger, readMenu);

  return {
    requested,
    active,
    available: finalAvailable,
    changed,
    evidence: { submenuExpanded: needsSubmenu },
  };
}

/**
 * `model.inspect` & `model.select` for Google Flow (`flow.google.com`).
 * Supports `Flow 智能体` (`options.agentMode`), `设置触发器` popover:
 * `mediaMode` (`image`/`video`), `videoType` (`frames`/`ingredients`),
 * `model` (`Nano Banana 2.1`, `Omni 1.2 Flash`, `Veo 3.1 - Lite`),
 * `thinking`/`effort` (`低`/`中`/`高`), `aspectRatio`, `duration`, `count`.
 */
import type {
  ModelInspectResult,
  ModelSelectParams,
  ModelSelectResult,
} from '@/features/bridge/protocol';

import {
  isRendered,
  isVisuallyVisible,
  isVoyagerUiElement,
  normalizeForCompare,
  pressEscape,
  queryAll,
} from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { cleanTextWithoutIcons, visibleOptionText } from '../../shared/siteHelpers';
import {
  findFlowAgentPanelClose,
  findFlowAgentToggle,
  findFlowSettingsTrigger,
  isFlowAgentActive,
} from '../pageReaders';
import { findDurationSlider, setDurationSlider, sliderSeconds } from './durationSlider';

const MENU_TIMEOUT_MS = 5_000;

const THINKING_PATTERNS: readonly { index: number; pattern: RegExp }[] = [
  { index: 0, pattern: /^(?:低|low)(?:\s|$)/i },
  { index: 1, pattern: /^(?:中|medium)(?:\s|$)/i },
  { index: 2, pattern: /^(?:高|high)(?:\s|$)/i },
];

const MODEL_ALIASES: Readonly<Record<string, string>> = {
  'nano-banana': 'nano banana',
  nanobanana: 'nano banana',
  omni: 'omni',
  veo: 'veo',
};

function findSettingsSurface(): HTMLElement | null {
  const selectors = [
    '.cdk-overlay-container [role="menu"]',
    '.cdk-overlay-container [role="dialog"]',
    '.cdk-overlay-container .cdk-overlay-pane',
    '[role="menu"]',
    '[role="dialog"]',
    '[role="listbox"]',
    '.flow-settings-popover',
  ];
  for (const selector of selectors) {
    for (const el of queryAll<HTMLElement>(document, selector)) {
      if (isVisuallyVisible(el) && !isVoyagerUiElement(el)) return el;
    }
  }
  return null;
}

function surfaceOptions(surface: HTMLElement): HTMLElement[] {
  return queryAll<HTMLElement>(
    surface,
    '[role="menuitemradio"], [role="menuitem"], [role="option"], [role="radio"], [role="tab"], button',
  ).filter((el) => isVisuallyVisible(el) && !isVoyagerUiElement(el));
}

/** Items of a menu opened from the settings popover (the model family list). */
function nestedMenuLabels(surface: HTMLElement): string[] {
  const scope = document.querySelector('.cdk-overlay-container') ?? document;
  return queryAll<HTMLElement>(scope, '[role="menuitem"], [role="menuitemradio"], [role="option"]')
    .filter((el) => !surface.contains(el) && isVisuallyVisible(el))
    .map(visibleOptionText)
    .filter(Boolean);
}

function isDropdownTrigger(el: HTMLElement): boolean {
  if (el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-expanded')) return true;
  const raw = normalizeForCompare(el.textContent ?? '').toLowerCase();
  if (raw.includes('arrow_drop_down') || raw.includes('expand_more')) return true;
  const role = el.getAttribute('role');
  if (role === 'menuitemradio' || role === 'radio' || role === 'option' || role === 'tab') {
    return false;
  }
  const aria = (el.getAttribute('aria-label') ?? '').toLowerCase();
  return /选择模型|model|宽高比|aspect/.test(aria);
}

function isOptionSelected(el: HTMLElement): boolean {
  return (
    el.getAttribute('aria-checked') === 'true' ||
    el.getAttribute('aria-selected') === 'true' ||
    el.getAttribute('aria-pressed') === 'true' ||
    el.classList.contains('selected') ||
    el.classList.contains('is-selected') ||
    el.classList.contains('active')
  );
}

function matchOption(
  surface: HTMLElement,
  predicate: (label: string, el: HTMLElement) => boolean,
): HTMLElement | null {
  return (
    surfaceOptions(surface).find(
      (el) => !isDropdownTrigger(el) && predicate(visibleOptionText(el), el),
    ) ?? null
  );
}

function normalizeModelQuery(s: string): string {
  return s.trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
}

function modelMatchesQuery(label: string, el: HTMLElement, normalizedQuery: string): boolean {
  const normLabel = normalizeModelQuery(label);
  const normId = normalizeModelQuery(
    el.getAttribute('data-model-id') ?? el.getAttribute('data-test-id') ?? '',
  );
  return (
    normLabel === normalizedQuery ||
    normLabel.includes(normalizedQuery) ||
    normId.includes(normalizedQuery)
  );
}

function findModelDropdownButton(surface: HTMLElement): HTMLElement | null {
  const byAria = queryAll<HTMLElement>(
    surface,
    'button[aria-label*="选择模型"], button[aria-label*="model" i]',
  ).find((el) => isVisuallyVisible(el) && !isVoyagerUiElement(el));
  if (byAria) return byAria;
  return (
    surfaceOptions(surface).find(
      (el) =>
        el.tagName.toLowerCase() === 'button' &&
        /nano\s*banana|omni|veo/i.test(visibleOptionText(el)),
    ) ?? null
  );
}

function findAspectRatioDropdownButton(surface: HTMLElement): HTMLElement | null {
  const byAria = queryAll<HTMLElement>(
    surface,
    'button[aria-label*="宽高比"], button[aria-label*="aspect" i]',
  ).find((el) => isVisuallyVisible(el) && !isVoyagerUiElement(el));
  if (byAria) return byAria;
  return (
    surfaceOptions(surface).find(
      (el) => isDropdownTrigger(el) && /\d+:\d+/.test(visibleOptionText(el)),
    ) ?? null
  );
}

async function selectFromNestedOverlay(
  ctx: SiteOpContext['ctx'],
  surface: HTMLElement,
  dropdownBtn: HTMLElement,
  predicate: (label: string, el: HTMLElement) => boolean,
): Promise<HTMLElement | null> {
  ctx.click(dropdownBtn);
  const overlayScope = document.querySelector('.cdk-overlay-container') ?? document;
  const findNested = (): HTMLElement | null => {
    const candidates = queryAll<HTMLElement>(
      overlayScope,
      '[role="menuitemradio"], [role="menuitem"], [role="option"], [role="radio"], button',
    ).filter(
      (el) =>
        isVisuallyVisible(el) &&
        !isVoyagerUiElement(el) &&
        el !== dropdownBtn &&
        !isDropdownTrigger(el),
    );
    const outside = candidates.filter((el) => !surface.contains(el));
    return (
      outside.find((el) => predicate(visibleOptionText(el), el)) ??
      candidates.find((el) => predicate(visibleOptionText(el), el)) ??
      null
    );
  };
  const nestedOpt = await ctx.waitFor(findNested, {
    timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
  });
  if (!nestedOpt) return null;
  if (!isOptionSelected(nestedOpt)) {
    ctx.click(nestedOpt);
    await ctx.waitFor(
      () => (!isVisuallyVisible(nestedOpt) || isOptionSelected(nestedOpt) ? true : null),
      { timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS) },
    );
  }
  return nestedOpt;
}

async function ensureSettingsOpen(
  ctx: SiteOpContext['ctx'],
  trigger: HTMLButtonElement,
): Promise<HTMLElement> {
  const existing = findSettingsSurface();
  if (existing) return existing;
  ctx.click(trigger);
  const opened = await ctx.waitFor(() => findSettingsSurface(), {
    timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
  });
  if (!opened) ctx.fail('menu-not-found', 'Google Flow settings popover did not open.');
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

function resolveThinkingIndex(raw: string | number | undefined): number | null {
  if (typeof raw === 'number') return raw >= 0 && raw <= 2 ? raw : null;
  if (typeof raw !== 'string') return null;
  const match = THINKING_PATTERNS.find(({ pattern }) => pattern.test(raw.trim()));
  return match ? match.index : null;
}

function clickOptionIfUnselected(ctx: SiteOpContext['ctx'], option: HTMLElement): boolean {
  if (isOptionSelected(option)) return false;
  ctx.click(option);
  return true;
}

export async function runFlowModelInspect(): Promise<ModelInspectResult> {
  const trigger = findFlowSettingsTrigger();
  const agent = findFlowAgentToggle();
  return {
    triggerText: trigger ? cleanTextWithoutIcons(trigger) : '',
    triggerEffortAttr: agent ? (isFlowAgentActive(agent) ? 'agent:on' : 'agent:off') : null,
    triggerExpanded: trigger?.getAttribute('aria-expanded') === 'true',
    mode: 'chat',
  };
}

export async function runFlowModelSelect(
  { ctx }: SiteOpContext,
  params: ModelSelectParams,
): Promise<ModelSelectResult> {
  let changed = false;
  const opts = params.options;

  // A new project can open with the agent's side panel holding the only composer.
  const panelClose = opts?.agentMode === false ? findFlowAgentPanelClose() : null;
  if (panelClose) {
    ctx.click(panelClose);
    changed = true;
    await ctx.waitFor(() => (findFlowAgentToggle() ? true : null), {
      timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
    });
  }

  if (opts?.agentMode !== undefined) {
    const agentBtn = findFlowAgentToggle();
    if (!agentBtn) {
      return ctx.fail('selector-missing', 'Flow Agent toggle button was not found.');
    }
    if (isFlowAgentActive(agentBtn) !== opts.agentMode) {
      ctx.click(agentBtn);
      changed = true;
      await ctx.waitFor(() => (isFlowAgentActive(agentBtn) === opts.agentMode ? true : null), {
        timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
      });
    }
  }

  const trigger = findFlowSettingsTrigger();
  if (!trigger) return ctx.fail('selector-missing', 'Google Flow settings trigger was not found.');
  const surface = await ensureSettingsOpen(ctx, trigger);

  const rawModel = 'preset' in params.target ? params.target.preset : params.target.model;
  const previousLabel = cleanTextWithoutIcons(trigger) || visibleOptionText(trigger);
  const thinkingOptions = surfaceOptions(surface).filter((el) =>
    THINKING_PATTERNS.some(({ pattern }) => pattern.test(visibleOptionText(el))),
  );
  const prevThinkingIdx = thinkingOptions.findIndex(isOptionSelected);
  const previous = {
    modelId: null,
    modelLabel: previousLabel,
    effortIndex: prevThinkingIdx >= 0 ? prevThinkingIdx : null,
    effortMax: thinkingOptions.length > 0 ? thinkingOptions.length - 1 : null,
  };

  if (opts?.mediaMode) {
    const pattern = opts.mediaMode === 'image' ? /^(?:图片|image)$/i : /^(?:视频|video)$/i;
    const modeOpt = matchOption(surface, (label) => pattern.test(label));
    if (!modeOpt) {
      await closeSettings(ctx, trigger);
      return ctx.fail('mode-unavailable', `Flow media mode "${opts.mediaMode}" was not found.`);
    }
    if (clickOptionIfUnselected(ctx, modeOpt)) changed = true;
  }

  if (opts?.videoType) {
    const pattern = opts.videoType === 'frames' ? /^(?:帧|frames)$/i : /^(?:素材|ingredients)$/i;
    const typeOpt = matchOption(surface, (label) => pattern.test(label));
    if (!typeOpt) {
      await closeSettings(ctx, trigger);
      return ctx.fail('mode-unavailable', `Flow video type "${opts.videoType}" was not found.`);
    }
    if (clickOptionIfUnselected(ctx, typeOpt)) changed = true;
  }

  const isCurrent = rawModel.trim().toLowerCase() === 'current';
  const normalizedQuery = normalizeModelQuery(
    MODEL_ALIASES[rawModel.trim().toLowerCase()] ?? rawModel,
  );
  let modelOpt: HTMLElement | null = isCurrent
    ? matchOption(
        surface,
        (label, el) =>
          isOptionSelected(el) &&
          (Boolean(el.getAttribute('data-model-id') || el.getAttribute('data-test-id')) ||
            /nano\s*banana|omni|veo/i.test(label)),
      )
    : matchOption(surface, (label, el) => modelMatchesQuery(label, el, normalizedQuery));

  let chosenModelLabel = (modelOpt ? visibleOptionText(modelOpt) : '') || previousLabel;
  if (!isCurrent && modelOpt) {
    if (clickOptionIfUnselected(ctx, modelOpt)) changed = true;
  } else {
    const dropdownBtn = findModelDropdownButton(surface);
    if (isCurrent) {
      if (dropdownBtn) chosenModelLabel = visibleOptionText(dropdownBtn) || chosenModelLabel;
    } else if (dropdownBtn) {
      const btnLabel = visibleOptionText(dropdownBtn);
      if (modelMatchesQuery(btnLabel, dropdownBtn, normalizedQuery)) {
        modelOpt = dropdownBtn;
        chosenModelLabel = btnLabel;
      } else {
        const nestedOpt = await selectFromNestedOverlay(ctx, surface, dropdownBtn, (label, el) =>
          modelMatchesQuery(label, el, normalizedQuery),
        );
        if (!nestedOpt) {
          const available = nestedMenuLabels(surface);
          await closeSettings(ctx, trigger);
          return ctx.fail(
            'model-not-found',
            `Model "${rawModel}" was not found in Google Flow settings.`,
            { model: rawModel, available },
          );
        }
        modelOpt = nestedOpt;
        chosenModelLabel = visibleOptionText(nestedOpt) || visibleOptionText(dropdownBtn);
        changed = true;
      }
    } else {
      await closeSettings(ctx, trigger);
      return ctx.fail(
        'model-not-found',
        `Model "${rawModel}" was not found in Google Flow settings.`,
        {
          model: rawModel,
          available: surfaceOptions(surface).map(visibleOptionText),
        },
      );
    }
  }

  const thinkingQuery =
    'preset' in params.target
      ? undefined
      : (params.target.thinking ??
        ('effort' in params.target ? params.target.effort : undefined) ??
        ('effortIndex' in params.target ? params.target.effortIndex : undefined));
  let chosenEffortIdx = prevThinkingIdx >= 0 ? prevThinkingIdx : null;
  if (thinkingQuery !== undefined) {
    const desiredIdx = resolveThinkingIndex(thinkingQuery);
    if (desiredIdx === null) {
      await closeSettings(ctx, trigger);
      return ctx.fail(
        'effort-unavailable',
        `Unsupported thinking level "${String(thinkingQuery)}".`,
      );
    }
    const currentThinking = surfaceOptions(surface).filter((el) =>
      THINKING_PATTERNS.some(({ pattern }) => pattern.test(visibleOptionText(el))),
    );
    const targetThinking =
      currentThinking.find((el) =>
        THINKING_PATTERNS[desiredIdx]?.pattern.test(visibleOptionText(el)),
      ) ?? currentThinking[desiredIdx];
    if (!targetThinking) {
      await closeSettings(ctx, trigger);
      return ctx.fail(
        'effort-unavailable',
        'Thinking level option is unavailable in Flow settings.',
      );
    }
    if (clickOptionIfUnselected(ctx, targetThinking)) changed = true;
    chosenEffortIdx = desiredIdx;
  }

  if (opts?.aspectRatio) {
    const ratio = opts.aspectRatio.trim();
    const directRatio = matchOption(surface, (label) => label.includes(ratio));
    if (directRatio) {
      if (clickOptionIfUnselected(ctx, directRatio)) changed = true;
    } else {
      const ratioBtn = findAspectRatioDropdownButton(surface);
      if (!ratioBtn) {
        await closeSettings(ctx, trigger);
        return ctx.fail('bad-request', `Aspect ratio "${ratio}" was not found in Flow settings.`);
      }
      if (!visibleOptionText(ratioBtn).includes(ratio)) {
        const nestedRatio = await selectFromNestedOverlay(ctx, surface, ratioBtn, (label) =>
          label.includes(ratio),
        );
        if (!nestedRatio) {
          await closeSettings(ctx, trigger);
          return ctx.fail('bad-request', `Aspect ratio "${ratio}" was not found in Flow settings.`);
        }
        changed = true;
      }
    }
  }

  if (opts?.duration) {
    const dur = opts.duration.trim().toLowerCase();
    const num = dur.replace(/[^\d.]/g, '');
    const opt = matchOption(surface, (label) => {
      const lower = label.toLowerCase();
      return lower === dur || (Boolean(num) && (lower === `${num}s` || lower === `${num}秒`));
    });
    const slider = opt ? null : findDurationSlider(surface);
    if (opt) {
      if (clickOptionIfUnselected(ctx, opt)) changed = true;
    } else if (slider && num && (await setDurationSlider(ctx, surface, slider, Number(num)))) {
      changed = true;
    } else {
      const range = slider ? sliderSeconds(surface, slider) : null;
      await closeSettings(ctx, trigger);
      return ctx.fail(
        'bad-request',
        `Duration "${opts.duration}" was not found in Flow settings.`,
        range ? { available: [`${range.min}s-${range.max}s`] } : undefined,
      );
    }
  }

  if (opts?.resolution) {
    const res = opts.resolution.trim().toLowerCase();
    const opt = matchOption(surface, (label) => label.toLowerCase().startsWith(res));
    if (!opt) {
      await closeSettings(ctx, trigger);
      return ctx.fail(
        'bad-request',
        `Resolution "${opts.resolution}" was not found in Flow settings.`,
      );
    }
    if (clickOptionIfUnselected(ctx, opt)) changed = true;
  }

  if (opts?.count !== undefined) {
    const targetCount = opts.count;
    const opt = matchOption(surface, (label) => {
      const lower = label.toLowerCase();
      return lower === `x${targetCount}` || lower === `${targetCount}`;
    });
    if (!opt) {
      await closeSettings(ctx, trigger);
      return ctx.fail(
        'bad-request',
        `Generation count "x${targetCount}" was not found in Flow settings.`,
      );
    }
    if (clickOptionIfUnselected(ctx, opt)) changed = true;
  }

  await closeSettings(ctx, trigger);

  const agentBtn = findFlowAgentToggle();
  return {
    changed,
    ...(params.capturePrevious ? { previous } : {}),
    observed: {
      modelId:
        modelOpt?.getAttribute('data-model-id') ?? modelOpt?.getAttribute('data-test-id') ?? null,
      modelLabel: chosenModelLabel || cleanTextWithoutIcons(trigger),
      effortIndex: chosenEffortIdx,
      effortMax: thinkingOptions.length > 0 ? thinkingOptions.length - 1 : null,
    },
    evidence: {
      triggerText: cleanTextWithoutIcons(trigger),
      agentMode: isFlowAgentActive(agentBtn),
      ...(opts ? { options: opts } : {}),
    },
  };
}

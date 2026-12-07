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

import { isRendered, normalizeForCompare, pressEscape, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText } from '../../shared/siteHelpers';
import { findFlowAgentToggle, findFlowSettingsTrigger, isFlowAgentActive } from '../pageReaders';

const MENU_TIMEOUT_MS = 5_000;

const THINKING_PATTERNS: readonly { index: number; pattern: RegExp }[] = [
  { index: 0, pattern: /^(?:低|low)$/i },
  { index: 1, pattern: /^(?:中|medium)$/i },
  { index: 2, pattern: /^(?:高|high)$/i },
];

const MODEL_ALIASES: Readonly<Record<string, string>> = {
  'nano-banana': 'nano banana',
  nanobanana: 'nano banana',
  omni: 'omni',
  veo: 'veo',
};

function findSettingsSurface(): HTMLElement | null {
  for (const el of queryAll<HTMLElement>(
    document,
    '[role="menu"], [role="dialog"], [role="listbox"], .flow-settings-popover',
  )) {
    if (isRendered(el)) return el;
  }
  return null;
}

function surfaceOptions(surface: HTMLElement): HTMLElement[] {
  return queryAll<HTMLElement>(
    surface,
    '[role="menuitemradio"], [role="menuitem"], [role="option"], [role="tab"], button',
  ).filter(isRendered);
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
  return surfaceOptions(surface).find((el) => predicate(buttonLabelText(el), el)) ?? null;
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
    triggerText: trigger ? normalizeForCompare(trigger.textContent ?? '') : '',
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
  const previousLabel = normalizeForCompare(trigger.textContent ?? '');
  const thinkingOptions = surfaceOptions(surface).filter((el) =>
    THINKING_PATTERNS.some(({ pattern }) => pattern.test(buttonLabelText(el))),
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
  const normalizedQuery = (
    MODEL_ALIASES[rawModel.trim().toLowerCase()] ?? rawModel.trim()
  ).toLowerCase();
  const modelOpt = isCurrent
    ? matchOption(
        surface,
        (label, el) =>
          isOptionSelected(el) &&
          (Boolean(el.getAttribute('data-model-id') || el.getAttribute('data-test-id')) ||
            /nano\s*banana|omni|veo/i.test(label)),
      )
    : matchOption(surface, (label, el) => {
        const lower = label.toLowerCase();
        const id = (
          el.getAttribute('data-model-id') ??
          el.getAttribute('data-test-id') ??
          ''
        ).toLowerCase();
        return (
          lower === normalizedQuery ||
          lower.includes(normalizedQuery) ||
          id.includes(normalizedQuery)
        );
      });
  if (!isCurrent && !modelOpt) {
    await closeSettings(ctx, trigger);
    return ctx.fail(
      'model-not-found',
      `Model "${rawModel}" was not found in Google Flow settings.`,
      {
        model: rawModel,
        available: surfaceOptions(surface).map(buttonLabelText),
      },
    );
  }
  const chosenModelLabel = (modelOpt ? buttonLabelText(modelOpt) : '') || previousLabel;
  if (!isCurrent && modelOpt && clickOptionIfUnselected(ctx, modelOpt)) changed = true;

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
      THINKING_PATTERNS.some(({ pattern }) => pattern.test(buttonLabelText(el))),
    );
    const targetThinking =
      currentThinking.find((el) =>
        THINKING_PATTERNS[desiredIdx]?.pattern.test(buttonLabelText(el)),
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
    const opt = matchOption(surface, (label) => label.includes(ratio));
    if (!opt) {
      await closeSettings(ctx, trigger);
      return ctx.fail('bad-request', `Aspect ratio "${ratio}" was not found in Flow settings.`);
    }
    if (clickOptionIfUnselected(ctx, opt)) changed = true;
  }

  if (opts?.duration) {
    const dur = opts.duration.trim().toLowerCase();
    const num = dur.replace(/[^\d.]/g, '');
    const opt = matchOption(surface, (label) => {
      const lower = label.toLowerCase();
      return lower === dur || (Boolean(num) && (lower === `${num}s` || lower === `${num}秒`));
    });
    if (!opt) {
      await closeSettings(ctx, trigger);
      return ctx.fail('bad-request', `Duration "${opts.duration}" was not found in Flow settings.`);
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
      modelLabel: chosenModelLabel || normalizeForCompare(trigger.textContent ?? ''),
      effortIndex: chosenEffortIdx,
      effortMax: thinkingOptions.length > 0 ? thinkingOptions.length - 1 : null,
    },
    evidence: {
      triggerText: normalizeForCompare(trigger.textContent ?? ''),
      agentMode: isFlowAgentActive(agentBtn),
      ...(opts ? { options: opts } : {}),
    },
  };
}

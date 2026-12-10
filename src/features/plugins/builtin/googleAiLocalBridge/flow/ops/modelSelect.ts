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

import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { cleanTextWithoutIcons, visibleOptionText } from '../../shared/siteHelpers';
import {
  findFlowAgentPanelClose,
  findFlowAgentToggle,
  findFlowSettingsTrigger,
  isFlowAgentActive,
} from '../pageReaders';
import {
  type FlowSettings,
  type OptionMatch,
  isOptionSelected,
  openFlowSettings,
} from './settingsSurface';

const AGENT_TIMEOUT_MS = 5_000;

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

function normalizeModelQuery(s: string): string {
  return s.trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
}

function modelMatching(rawModel: string): OptionMatch {
  const query = normalizeModelQuery(MODEL_ALIASES[rawModel.trim().toLowerCase()] ?? rawModel);
  return (label, el) => {
    const normLabel = normalizeModelQuery(label);
    const normId = normalizeModelQuery(
      el.getAttribute('data-model-id') ?? el.getAttribute('data-test-id') ?? '',
    );
    return normLabel === query || normLabel.includes(query) || normId.includes(query);
  };
}

const isSelectedModel: OptionMatch = (label, el) =>
  isOptionSelected(el) &&
  (Boolean(el.getAttribute('data-model-id') || el.getAttribute('data-test-id')) ||
    /nano\s*banana|omni|veo/i.test(label));

function thinkingLevels(settings: FlowSettings): HTMLElement[] {
  return settings
    .options()
    .filter((el) => THINKING_PATTERNS.some(({ pattern }) => pattern.test(visibleOptionText(el))));
}

function resolveThinkingIndex(raw: string | number): number | null {
  if (typeof raw === 'number') return raw >= 0 && raw <= 2 ? raw : null;
  const match = THINKING_PATTERNS.find(({ pattern }) => pattern.test(raw.trim()));
  return match ? match.index : null;
}

/**
 * Closes the agent's side panel when the agent goes off (a new project can open
 * with it holding the only composer), then sets the toggle. True when it clicked.
 */
async function setAgentMode(ctx: SiteOpContext['ctx'], agentMode: boolean): Promise<boolean> {
  let changed = false;
  const wait = (done: () => boolean) =>
    ctx.waitFor(() => (done() ? true : null), {
      timeoutMs: budgetRemaining(ctx, AGENT_TIMEOUT_MS),
    });
  const panelClose = agentMode ? null : findFlowAgentPanelClose();
  if (panelClose) {
    ctx.click(panelClose);
    changed = true;
    await wait(() => findFlowAgentToggle() !== null);
  }
  const agentBtn =
    findFlowAgentToggle() ??
    ctx.fail('selector-missing', 'Flow Agent toggle button was not found.');
  if (isFlowAgentActive(agentBtn) !== agentMode) {
    ctx.click(agentBtn);
    changed = true;
    await wait(() => isFlowAgentActive(agentBtn) === agentMode);
  }
  return changed;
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
  const opts = params.options;
  const target = params.target;
  const agentChanged =
    opts?.agentMode === undefined ? false : await setAgentMode(ctx, opts.agentMode);

  const trigger =
    findFlowSettingsTrigger() ??
    ctx.fail('selector-missing', 'Google Flow settings trigger was not found.');
  const settings = await openFlowSettings(ctx, trigger);

  const rawModel = 'preset' in target ? target.preset : target.model;
  const previousLabel = cleanTextWithoutIcons(trigger) || visibleOptionText(trigger);
  const levels = thinkingLevels(settings);
  const prevThinkingIdx = levels.findIndex(isOptionSelected);
  const effortMax = levels.length > 0 ? levels.length - 1 : null;
  const previous = {
    modelId: null,
    modelLabel: previousLabel,
    effortIndex: prevThinkingIdx >= 0 ? prevThinkingIdx : null,
    effortMax,
  };

  if (opts?.mediaMode) {
    const pattern = opts.mediaMode === 'image' ? /^(?:图片|image)$/i : /^(?:视频|video)$/i;
    await settings.choose(
      { kind: 'option', match: (label) => pattern.test(label) },
      { code: 'mode-unavailable', message: `Flow media mode "${opts.mediaMode}" was not found.` },
    );
  }

  if (opts?.videoType) {
    const pattern = opts.videoType === 'frames' ? /^(?:帧|frames)$/i : /^(?:素材|ingredients)$/i;
    await settings.choose(
      { kind: 'option', match: (label) => pattern.test(label) },
      { code: 'mode-unavailable', message: `Flow video type "${opts.videoType}" was not found.` },
    );
  }

  const model =
    rawModel.trim().toLowerCase() === 'current'
      ? settings.current(isSelectedModel, 'model')
      : await settings.choose(
          { kind: 'menu', match: modelMatching(rawModel), menu: 'model' },
          {
            code: 'model-not-found',
            message: `Model "${rawModel}" was not found in Google Flow settings.`,
            details: { model: rawModel },
            listOffered: true,
          },
        );

  const thinkingQuery =
    'preset' in target
      ? undefined
      : (target.thinking ??
        ('effort' in target ? target.effort : undefined) ??
        ('effortIndex' in target ? target.effortIndex : undefined));
  let chosenEffortIdx = previous.effortIndex;
  if (thinkingQuery !== undefined) {
    const desiredIdx = resolveThinkingIndex(thinkingQuery);
    if (desiredIdx === null) {
      return settings.refuse({
        code: 'effort-unavailable',
        message: `Unsupported thinking level "${String(thinkingQuery)}".`,
      });
    }
    const current = thinkingLevels(settings);
    const element =
      current.find((el) => THINKING_PATTERNS[desiredIdx]?.pattern.test(visibleOptionText(el))) ??
      current[desiredIdx];
    await settings.choose(
      { kind: 'element', element },
      {
        code: 'effort-unavailable',
        message: 'Thinking level option is unavailable in Flow settings.',
      },
    );
    chosenEffortIdx = desiredIdx;
  }

  if (opts?.aspectRatio) {
    const ratio = opts.aspectRatio.trim();
    await settings.choose(
      { kind: 'menu', match: (label) => label.includes(ratio), menu: 'aspectRatio' },
      { code: 'bad-request', message: `Aspect ratio "${ratio}" was not found in Flow settings.` },
    );
  }

  if (opts?.duration) {
    const dur = opts.duration.trim().toLowerCase();
    const num = dur.replace(/[^\d.]/g, '');
    const match: OptionMatch = (label) => {
      const lower = label.toLowerCase();
      return lower === dur || (Boolean(num) && (lower === `${num}s` || lower === `${num}秒`));
    };
    await settings.choose(
      { kind: 'length', match, seconds: num ? Number(num) : null },
      {
        code: 'bad-request',
        message: `Duration "${opts.duration}" was not found in Flow settings.`,
        listOffered: true,
      },
    );
  }

  if (opts?.resolution) {
    const res = opts.resolution.trim().toLowerCase();
    await settings.choose(
      { kind: 'option', match: (label) => label.toLowerCase().startsWith(res) },
      {
        code: 'bad-request',
        message: `Resolution "${opts.resolution}" was not found in Flow settings.`,
      },
    );
  }

  if (opts?.count !== undefined) {
    const count = opts.count;
    await settings.choose(
      {
        kind: 'option',
        match: (label) => [`x${count}`, `${count}`].includes(label.toLowerCase()),
      },
      {
        code: 'bad-request',
        message: `Generation count "x${count}" was not found in Flow settings.`,
      },
    );
  }

  await settings.close();

  return {
    changed: agentChanged || settings.changed,
    ...(params.capturePrevious ? { previous } : {}),
    observed: {
      modelId:
        model.element?.getAttribute('data-model-id') ??
        model.element?.getAttribute('data-test-id') ??
        null,
      modelLabel: model.label || previousLabel || cleanTextWithoutIcons(trigger),
      effortIndex: chosenEffortIdx,
      effortMax,
    },
    evidence: {
      triggerText: cleanTextWithoutIcons(trigger),
      agentMode: isFlowAgentActive(findFlowAgentToggle()),
      ...(opts ? { options: opts } : {}),
    },
  };
}

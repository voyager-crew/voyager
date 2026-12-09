/**
 * `model.inspect`, `model.select` and `tools.select` for Flow Music
 * (`www.flowmusic.app`). Its Chat settings hold three submenus: Instrument
 * (`target.model`, e.g. "Lyria 3.5"), Ghostwriter (`options.ghostwriter`)
 * and Producer (`options.producer`). Length and vocals are asked for in the
 * prompt: the page has no duration control and no tool switches.
 */
import type {
  ModelInspectResult,
  ModelSelectParams,
  ModelSelectResult,
  ToolsSelectParams,
  ToolsSelectResult,
} from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText } from '../../shared/siteHelpers';
import { findFlowMusicSettingsButton } from '../pageReaders';
import { type FlowMusicSetting, chooseSetting, readSetting } from './chatSettings';

const SUPPORTED_OPTIONS = new Set(['ghostwriter', 'producer']);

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
  const options = params.options ?? {};
  if (options.duration !== undefined) {
    ctx.fail('bad-request', 'Flow Music has no duration control; put the length in the prompt.', {
      option: 'duration',
    });
  }
  const unsupported = Object.keys(options).filter((key) => !SUPPORTED_OPTIONS.has(key));
  if (unsupported.length > 0) {
    ctx.fail('bad-request', `Flow Music has no ${unsupported.join(', ')} setting.`, {
      unsupported,
    });
  }
  const trigger =
    findFlowMusicSettingsButton() ??
    ctx.fail('selector-missing', 'Flow Music Chat settings button was not found.');
  const wanted = ('preset' in params.target ? params.target.preset : params.target.model).trim();

  const steps: [FlowMusicSetting, string][] = [];
  if (wanted.toLowerCase() !== 'current') steps.push(['instrument', wanted]);
  if (options.ghostwriter) steps.push(['ghostwriter', options.ghostwriter]);
  if (options.producer) steps.push(['producer', options.producer]);

  const previousInstrument = (await readSetting(ctx, trigger, 'instrument')).current;
  const changes: string[] = [];
  for (const [setting, value] of steps) {
    if ((await chooseSetting(ctx, trigger, setting, value)).changed) changes.push(setting);
  }
  const instrument = (await readSetting(ctx, trigger, 'instrument')).current;
  const selection = (label: string | null) => ({
    modelId: null,
    modelLabel: label ?? '',
    effortIndex: null,
    effortMax: null,
  });
  return {
    changed: changes.length > 0,
    ...(params.capturePrevious ? { previous: selection(previousInstrument) } : {}),
    observed: selection(instrument),
    evidence: { changes },
  };
}

export async function runFlowMusicToolsSelect(
  { ctx }: SiteOpContext,
  params: ToolsSelectParams,
): Promise<ToolsSelectResult> {
  if (params.tools.length > 0) {
    ctx.fail(
      'bad-request',
      'Flow Music has no tool switches; ask for vocals or an instrumental in the prompt.',
      { requested: params.tools, available: [] },
    );
  }
  return { requested: [], active: [], available: [], changed: false, evidence: { count: 0 } };
}

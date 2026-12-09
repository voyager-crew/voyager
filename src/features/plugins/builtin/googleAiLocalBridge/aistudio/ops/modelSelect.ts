/**
 * `model.inspect` (read-only) and `model.select` (leased) for AI Studio.
 * `target.model` is a model id (`gemini-4-neon`; `current` keeps the model),
 * `target.thinking` the Thinking level, and `options` the run settings.
 */
import type {
  ModelInspectResult,
  ModelSelectParams,
  ModelSelectResult,
  ModelSelection,
} from '@/features/bridge/protocol';

import type { SiteOpContext } from '../../shared/runtime';
import { isAiStudioMusicPage, isAiStudioRunning, readAiStudioModel } from '../pageReaders';
import {
  ensureRunSettings,
  findMatSelect,
  findRunSettings,
  pickMatSelect,
  readMatSelectValue,
} from '../settingsControls';
import { failOnPaymentGate } from './conversationReady';
import { pickAiStudioModel } from './modelPicker';
import { applyAiStudioOptions } from './runOptions';

function selection(): ModelSelection {
  const model = readAiStudioModel();
  return {
    modelId: model?.id ?? null,
    modelLabel: model?.title ?? '',
    effortIndex: null,
    effortMax: null,
  };
}

function thinkingShown(root: ParentNode | null): string | null {
  const select = root ? findMatSelect(root, /thinking level/i) : null;
  return select ? readMatSelectValue(select) : null;
}

export async function runAiStudioModelInspect(): Promise<ModelInspectResult> {
  const model = readAiStudioModel();
  return {
    triggerText: model ? [model.title, model.id].filter(Boolean).join(' · ').slice(0, 200) : '',
    triggerEffortAttr: thinkingShown(findRunSettings())?.slice(0, 200) ?? null,
    triggerExpanded: false,
    mode: 'chat',
  };
}

export async function runAiStudioModelSelect(
  { ctx }: SiteOpContext,
  params: ModelSelectParams,
): Promise<ModelSelectResult> {
  failOnPaymentGate(ctx);
  if (isAiStudioRunning()) {
    ctx.fail('composer-busy', 'AI Studio is still running a prompt.', { reason: 'generating' });
  }
  const previous = selection();
  const target = params.target;
  const wanted = ('preset' in target ? target.preset : target.model).trim();
  const thinking = 'preset' in target ? undefined : target.thinking;
  const changes: string[] = [];

  if (wanted !== 'current' && wanted !== previous.modelId) {
    if (isAiStudioMusicPage()) {
      ctx.fail(
        'model-not-found',
        'A music page keeps its model; open a new chat for another one.',
        {
          current: previous.modelId,
        },
      );
    }
    await pickAiStudioModel(ctx, wanted);
    changes.push('model');
  }

  const options = params.options ?? {};
  if (thinking !== undefined || Object.keys(options).length > 0) {
    const panel = await ensureRunSettings(ctx);
    if (thinking !== undefined) {
      const select =
        findMatSelect(panel, /thinking level/i) ??
        ctx.fail('effort-unavailable', 'AI Studio shows no thinking level for this model.');
      if (await pickMatSelect(ctx, select, thinking, 'thinking level')) changes.push('thinking');
    }
    changes.push(...(await applyAiStudioOptions(ctx, panel, options)));
  }

  return {
    changed: changes.length > 0,
    ...(params.capturePrevious ? { previous } : {}),
    observed: selection(),
    evidence: { changes, thinking: thinkingShown(findRunSettings()) },
  };
}

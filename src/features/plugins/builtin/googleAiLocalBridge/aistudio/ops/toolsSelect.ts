/**
 * `tools.select` (leased) for AI Studio: the switches under Tools in the run
 * settings. Google Search grounding starts on for most models, so
 * `exclusive` is how a caller turns it off: every switch not requested goes
 * off first (Function calling stays disabled while Search is on).
 */
import type { ToolsSelectParams, ToolsSelectResult } from '@/features/bridge/protocol';

import { isEnabledButton, isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { isAiStudioRunning } from '../pageReaders';
import { ensureRunSettings, slugOf } from '../settingsControls';
import { failOnPaymentGate } from './conversationReady';

/** Neutral names for the switches' labels; any other label is known by its slug. */
const TOOL_LABELS: readonly (readonly [string, RegExp])[] = [
  ['search', /google search/i],
  ['url-context', /url context/i],
  ['code-execution', /code execution/i],
  ['structured-outputs', /structured output/i],
  ['function-calling', /function calling/i],
  ['image-search', /image search/i],
];

interface ToolSwitch {
  readonly name: string;
  readonly label: string;
  readonly element: HTMLElement;
}

function toolName(label: string): string {
  return TOOL_LABELS.find(([, re]) => re.test(label))?.[0] ?? slugOf(label);
}

function readSwitches(panel: ParentNode): ToolSwitch[] {
  return queryAll<HTMLElement>(panel, 'ms-run-settings-slide-toggle [role="switch"]')
    .filter(isRendered)
    .map((element) => {
      const label = normalizeForCompare(element.getAttribute('aria-label') ?? '');
      return { name: toolName(label), label, element };
    });
}

const isOn = (tool: ToolSwitch): boolean => tool.element.getAttribute('aria-checked') === 'true';

async function setSwitch(ctx: SiteOpContext['ctx'], tool: ToolSwitch, on: boolean): Promise<void> {
  if (isOn(tool) === on) return;
  if (!isEnabledButton(tool.element)) {
    ctx.fail('bad-request', `AI Studio does not let "${tool.label}" change now.`, {
      tool: tool.name,
      hint: tool.name === 'function-calling' ? 'turn Google Search off first' : undefined,
    });
  }
  ctx.click(tool.element);
  const done = await ctx.waitFor(() => (isOn(tool) === on ? true : null), {
    timeoutMs: budgetRemaining(ctx, 2_000),
  });
  if (!done)
    ctx.fail('unverified', `AI Studio did not switch "${tool.label}" ${on ? 'on' : 'off'}.`);
}

export async function runAiStudioToolsSelect(
  { ctx }: SiteOpContext,
  params: ToolsSelectParams,
): Promise<ToolsSelectResult> {
  failOnPaymentGate(ctx);
  if (isAiStudioRunning()) {
    ctx.fail('composer-busy', 'AI Studio is still running a prompt.', { reason: 'generating' });
  }
  const requested = [...new Set(params.tools.map((tool) => slugOf(tool)))];
  const panel = await ensureRunSettings(ctx);
  let switches = readSwitches(panel);
  if (switches.length === 0) {
    const expand = queryAll<HTMLElement>(panel, 'button[aria-label*="tools" i]').find(isRendered);
    if (expand) {
      ctx.click(expand);
      switches =
        (await ctx.waitFor(() => (readSwitches(panel).length > 0 ? readSwitches(panel) : null), {
          timeoutMs: budgetRemaining(ctx, 2_000),
        })) ?? [];
    }
  }
  const available = switches.map((tool) => tool.name);
  const missing = requested.filter((name) => !available.includes(name));
  if (missing.length > 0) {
    ctx.fail('bad-request', `AI Studio has no ${missing.join(', ')} tool for this model.`, {
      missing,
      available,
    });
  }
  const before = switches.map(isOn);
  if (params.exclusive) {
    for (const tool of switches) {
      if (!requested.includes(tool.name)) await setSwitch(ctx, tool, false);
    }
  }
  for (const tool of switches) {
    if (requested.includes(tool.name)) await setSwitch(ctx, tool, true);
  }
  return {
    requested,
    active: switches.filter(isOn).map((tool) => tool.name),
    available,
    changed: switches.some((tool, index) => isOn(tool) !== before[index]),
    evidence: { labels: switches.map((tool) => tool.label) },
  };
}

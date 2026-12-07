/**
 * `tools.select` (leased) for NotebookLM (`notebook.google.com`):
 * toggles source discovery (`Fast Research`, `Web`) and Studio artifact
 * creation controls (`studio-panel` / `basic-create-artifact-button`).
 */
import type { ToolsSelectParams, ToolsSelectResult } from '@/features/bridge/protocol';

import { isRendered, queryAll } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText } from '../../shared/siteHelpers';

interface ToolTarget {
  readonly id: string;
  readonly element: HTMLElement;
  readonly active: boolean;
}

const KNOWN_TOOLS: readonly { id: string; pattern: RegExp }[] = [
  { id: 'fast-research', pattern: /fast\s*research|快速研究/i },
  { id: 'web', pattern: /\bweb\b|网络/i },
  { id: 'deep-research', pattern: /deep\s*research|深度研究/i },
  { id: 'audio-overview', pattern: /audio\s*overview|音频概览/i },
  { id: 'video-overview', pattern: /video\s*overview|视频概览/i },
  { id: 'mind-map', pattern: /mind\s*map|思维导图/i },
  { id: 'study-guide', pattern: /study\s*guide|学习指南/i },
  { id: 'briefing', pattern: /briefing|简报/i },
  { id: 'report', pattern: /report|报告/i },
];

function classifyTool(label: string): string {
  for (const spec of KNOWN_TOOLS) {
    if (spec.pattern.test(label)) return spec.id;
  }
  return label.toLowerCase().replace(/\s+/g, '-');
}

function isToolActive(el: HTMLElement): boolean {
  return (
    el.getAttribute('aria-pressed') === 'true' ||
    el.getAttribute('aria-checked') === 'true' ||
    el.getAttribute('aria-selected') === 'true' ||
    el.classList.contains('active') ||
    el.classList.contains('is-active')
  );
}

function discoverToolTargets(): ToolTarget[] {
  const candidates = queryAll<HTMLElement>(
    document,
    [
      'button[aria-label="Fast Research"]',
      'button[aria-label="Web"]',
      'source-picker button',
      'studio-panel basic-create-artifact-button',
      'studio-panel basic-create-artifact-button button',
      'studio-panel button',
    ].join(', '),
  ).filter(isRendered);

  const byId = new Map<string, ToolTarget>();
  for (const el of candidates) {
    const label = buttonLabelText(el);
    if (!label) continue;
    const id = classifyTool(label);
    if (!byId.has(id)) {
      byId.set(id, { id, element: el, active: isToolActive(el) });
    }
  }
  return [...byId.values()];
}

function canonicalize(raw: string): string {
  const norm = raw.trim().toLowerCase().replace(/_/g, '-');
  for (const spec of KNOWN_TOOLS) {
    if (spec.id === norm || spec.pattern.test(raw)) return spec.id;
  }
  return norm;
}

export async function runNotebookLmToolsSelect(
  { ctx }: SiteOpContext,
  params: ToolsSelectParams,
): Promise<ToolsSelectResult> {
  const targets = discoverToolTargets();
  const byId = new Map(targets.map((t) => [t.id, t]));
  const available = targets.map((t) => t.id);
  const requested = [...new Set(params.tools.map(canonicalize))];

  const missing = requested.filter((t) => !byId.has(t));
  if (missing.length > 0) {
    return ctx.fail(
      'menu-not-found',
      `Requested NotebookLM tool not found: ${missing.join(', ')}.`,
      {
        missing,
        available,
      },
    );
  }

  let changed = false;
  if (params.exclusive) {
    for (const target of targets) {
      if (!requested.includes(target.id) && isToolActive(target.element)) {
        ctx.click(target.element);
        changed = true;
      }
    }
  }

  const triggered: string[] = [];
  for (const id of requested) {
    const target = byId.get(id)!;
    const isStudioTrigger = Boolean(
      target.element.closest('studio-panel, basic-create-artifact-button'),
    );
    if (isStudioTrigger || !isToolActive(target.element)) {
      ctx.click(target.element);
      changed = true;
      triggered.push(id);
    }
  }

  const active = targets
    .filter((t) => isToolActive(t.element) || triggered.includes(t.id))
    .map((t) => t.id);

  return {
    requested,
    active,
    available,
    changed,
    evidence: { triggered },
  };
}

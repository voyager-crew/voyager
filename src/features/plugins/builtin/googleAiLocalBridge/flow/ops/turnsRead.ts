/**
 * `turns.read` (passive) for Google Flow (`flow.google.com`):
 * summarizes generated assets in Markdown and lists every generated `img` /
 * `video` / download button as `FileCandidate[]`.
 */
import {
  type FileCandidate,
  MAX_FILE_CANDIDATES,
  type TurnsReadParams,
  type TurnsReadResult,
} from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, queryAll, sha256Hex } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText } from '../../shared/siteHelpers';
import {
  type FlowMediaEntry,
  findFlowSettingsTrigger,
  hasFlowGeneratingBusy,
  readFlowAccountEvidence,
  readFlowGeneratedMedia,
  readFlowProjectId,
} from '../pageReaders';

function selectBatchEntries(
  all: readonly FlowMediaEntry[],
  params: TurnsReadParams,
): { entries: readonly FlowMediaEntry[]; turnKey: string } {
  if ('latest' in params) {
    if (all.length === 0) return { entries: [], turnKey: 'flow-gen-0-0' };
    return { entries: all, turnKey: `flow-gen-0-${all.length}` };
  }
  const match = /^flow-gen-(\d+)-(\d+)$/.exec(params.assistantTurnKey);
  if (match) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    return {
      entries: all.slice(start, end > start ? end : undefined),
      turnKey: params.assistantTurnKey,
    };
  }
  const batchMatch = /^flow-batch-(\d+)$/.exec(params.assistantTurnKey);
  if (batchMatch) {
    const start = Number(batchMatch[1]);
    return { entries: all.slice(start), turnKey: params.assistantTurnKey };
  }
  return { entries: all, turnKey: params.assistantTurnKey };
}

function discoverCandidates(entries: readonly FlowMediaEntry[]): FileCandidate[] {
  const seenHrefs = new Set<string>();
  const candidates: FileCandidate[] = [];
  let btnIdx = 0;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!seenHrefs.has(entry.src)) {
      seenHrefs.add(entry.src);
      candidates.push({
        kind: 'media',
        label: entry.label,
        href: entry.src,
        controlRef: `flow:media:${i}`,
      });
    }
    for (const btn of queryAll<HTMLElement>(
      entry.card,
      'button[aria-label*="下载"], button[aria-label*="Download" i], a[download]',
    )) {
      if (!isRendered(btn)) continue;
      const href = btn instanceof HTMLAnchorElement ? btn.getAttribute('href')?.trim() : undefined;
      if (href && seenHrefs.has(href)) continue;
      candidates.push({
        kind: 'button',
        label: buttonLabelText(btn) || `Download ${btnIdx + 1}`,
        ...(href ? { href } : {}),
        controlRef: `flow:btn:${btnIdx++}`,
      });
    }
  }
  return candidates.slice(0, MAX_FILE_CANDIDATES);
}

export async function runFlowTurnsRead(
  { ctx }: SiteOpContext,
  params: TurnsReadParams,
): Promise<TurnsReadResult> {
  if (readFlowProjectId() !== params.conversationId) {
    ctx.fail('unverified', 'The Flow tab shows another project.', {
      expected: params.conversationId,
      actual: readFlowProjectId(),
    });
  }
  if (hasFlowGeneratingBusy()) {
    ctx.fail('unverified', 'Google Flow is still generating assets.', {
      reason: 'still-generating',
    });
  }

  const all = readFlowGeneratedMedia();
  const { entries, turnKey } = selectBatchEntries(all, params);
  if (entries.length === 0) {
    return ctx.fail('selector-missing', 'No generated Flow assets were found on the page.');
  }

  const trigger = findFlowSettingsTrigger();
  const modelText = trigger ? normalizeForCompare(trigger.textContent ?? '') : '';
  const account = readFlowAccountEvidence();

  const lines: string[] = [
    `## Google Flow Generation (${entries.length} asset${entries.length === 1 ? '' : 's'})`,
  ];
  if (modelText) lines.push(`- **Settings**: ${modelText}`);
  if (account.plan) lines.push(`- **Plan**: ${String(account.plan)}`);
  if (account.credits) lines.push(`- **Credits**: ${String(account.credits)}`);
  lines.push('');
  entries.forEach((entry, index) => {
    const promptEl = entry.card.querySelector('[data-test-id*="prompt"], .prompt-text, figcaption');
    const prompt = normalizeForCompare(promptEl?.textContent ?? '');
    lines.push(
      `${index + 1}. **${entry.kind.toUpperCase()}** — ${entry.label}${prompt ? ` (${prompt})` : ''}`,
    );
  });

  const markdown = lines.join('\n').trim();
  const files = discoverCandidates(entries);
  return {
    markdown,
    turnKey,
    textSha256: await sha256Hex(markdown),
    files,
  };
}

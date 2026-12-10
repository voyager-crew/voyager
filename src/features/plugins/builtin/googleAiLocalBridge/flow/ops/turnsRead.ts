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
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText } from '../../shared/siteHelpers';
import {
  type FlowMediaEntry,
  findFlowSettingsTrigger,
  flowBatch,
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
      entries: end > start ? flowBatch(all, start, end) : flowBatch(all, start),
      turnKey: params.assistantTurnKey,
    };
  }
  const batchMatch = /^flow-batch-(\d+)$/.exec(params.assistantTurnKey);
  if (batchMatch) {
    const start = Number(batchMatch[1]);
    return { entries: flowBatch(all, start), turnKey: params.assistantTurnKey };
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

const VIDEO_THUMB_RE = /视频缩略图|video\s*thumb(?:nail)?/i;
const VIDEO_OPEN_TIMEOUT_MS = 8_000;

function readVideoSrc(video: HTMLVideoElement): string {
  return (
    video.getAttribute('data-hd-src')?.trim() ||
    video.currentSrc?.trim() ||
    video.getAttribute('src')?.trim() ||
    video.querySelector('source')?.getAttribute('src')?.trim() ||
    ''
  );
}

function findDocumentVideo(
  knownSrcs: ReadonlySet<string>,
): { video: HTMLVideoElement; src: string } | null {
  for (const video of queryAll<HTMLVideoElement>(document, 'video')) {
    if (!isRendered(video)) continue;
    const src = readVideoSrc(video);
    if (src && !knownSrcs.has(src)) return { video, src };
  }
  return null;
}

async function resolveVideoThumbnailEntries(
  ctx: SiteOpContext['ctx'],
  entries: readonly FlowMediaEntry[],
): Promise<readonly FlowMediaEntry[]> {
  if (entries.some((e) => e.kind === 'video')) return entries;
  const thumbIdx = entries.findIndex((e) => e.kind === 'image' && VIDEO_THUMB_RE.test(e.label));
  if (thumbIdx < 0) return entries;

  const knownSrcs = new Set(entries.map((e) => e.src));
  const target = entries[thumbIdx];
  const hoverTarget =
    target.element.closest<HTMLElement>('a, button, [role="button"]') ?? target.card;
  for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter']) {
    hoverTarget.dispatchEvent(new MouseEvent(type, { bubbles: true }));
  }
  let resolved = await ctx.waitFor(() => findDocumentVideo(knownSrcs), {
    timeoutMs: budgetRemaining(ctx, 1_500),
    minGapMs: 250,
    recheckMs: 250,
  });
  if (!resolved) {
    ctx.click(hoverTarget);
    resolved = await ctx.waitFor(() => findDocumentVideo(knownSrcs), {
      timeoutMs: budgetRemaining(ctx, VIDEO_OPEN_TIMEOUT_MS),
      minGapMs: 300,
      recheckMs: 300,
    });
  }
  if (!resolved) return entries;

  return entries.map((entry, idx) =>
    idx === thumbIdx
      ? {
          kind: 'video' as const,
          element: resolved.video,
          src: resolved.src,
          label: `Flow video ${idx + 1}`,
          card: entry.card,
        }
      : entry,
  );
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
  const { entries: rawEntries, turnKey } = selectBatchEntries(all, params);
  if (rawEntries.length === 0) {
    return ctx.fail('selector-missing', 'No generated Flow assets were found on the page.');
  }
  const entries = await resolveVideoThumbnailEntries(ctx, rawEntries);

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

/**
 * `turns.read` (passive) for NotebookLM (`notebook.google.com`):
 * extracts grounded Markdown answer + citations and discovers Studio media/
 * artifact downloads (`artifact-library`) as `FileCandidate[]`.
 */
import {
  type FileCandidate,
  MAX_FILE_CANDIDATES,
  type TurnsReadParams,
  type TurnsReadResult,
} from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, queryAll, sha256Hex } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText, elementToMarkdown } from '../../shared/siteHelpers';
import {
  hasNotebookLmBusy,
  readNotebookAssistantTurns,
  readNotebookLmId,
  readNotebookTurnKey,
  readStudioArtifacts,
} from '../pageReaders';

function extractCitations(turn: HTMLElement): string[] {
  const citations: string[] = [];
  const seen = new Set<string>();
  for (const el of queryAll<HTMLElement>(
    turn,
    '[data-citation], .citation-chip, button.citation-marker, a.citation-link, .source-citation',
  )) {
    if (!isRendered(el)) continue;
    const text = normalizeForCompare(
      el.getAttribute('aria-label') || el.getAttribute('data-citation') || el.textContent || '',
    );
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const href = el instanceof HTMLAnchorElement ? el.getAttribute('href')?.trim() : undefined;
    citations.push(href ? `[${text}](${href})` : text);
  }
  return citations;
}

function discoverStudioCandidates(turn: HTMLElement): FileCandidate[] {
  const candidates: FileCandidate[] = [];
  const seenHrefs = new Set<string>();
  const studio = readStudioArtifacts();
  let mediaIdx = 0;
  let btnIdx = 0;

  for (const media of [...queryAll<HTMLMediaElement>(turn, 'audio, video'), ...studio.media]) {
    const src =
      media.getAttribute('src')?.trim() ||
      media.querySelector('source')?.getAttribute('src')?.trim() ||
      '';
    if (!src || seenHrefs.has(src)) continue;
    seenHrefs.add(src);
    const card = media.closest('.artifact-card, [data-artifact-id], artifact-library > *');
    const title = normalizeForCompare(
      media.getAttribute('aria-label') ||
        card?.querySelector('.artifact-title, h3, h4')?.textContent ||
        '',
    );
    candidates.push({
      kind: 'media',
      label: title || `NotebookLM ${media.tagName.toLowerCase()} ${mediaIdx + 1}`,
      href: src,
      controlRef: `nb:media:${mediaIdx++}`,
    });
  }

  for (const el of studio.downloads) {
    const href = el instanceof HTMLAnchorElement ? el.getAttribute('href')?.trim() : undefined;
    if (href && seenHrefs.has(href)) continue;
    if (href) seenHrefs.add(href);
    candidates.push({
      kind: href ? 'media' : 'button',
      label: buttonLabelText(el) || `Studio artifact ${btnIdx + 1}`,
      ...(href ? { href } : {}),
      controlRef: `nb:btn:${btnIdx++}`,
    });
  }

  return candidates.slice(0, MAX_FILE_CANDIDATES);
}

export async function runNotebookLmTurnsRead(
  { ctx }: SiteOpContext,
  params: TurnsReadParams,
): Promise<TurnsReadResult> {
  if (readNotebookLmId() !== params.conversationId) {
    ctx.fail('unverified', 'The NotebookLM tab shows another notebook.', {
      expected: params.conversationId,
      actual: readNotebookLmId(),
    });
  }
  if (hasNotebookLmBusy()) {
    ctx.fail('unverified', 'NotebookLM is still generating a response.', {
      reason: 'still-generating',
    });
  }

  const assistants = readNotebookAssistantTurns();
  let turn: HTMLElement | undefined;
  let turnKey = '';

  if ('latest' in params) {
    turn = assistants.at(-1);
    if (turn) turnKey = readNotebookTurnKey(turn, 'nb-assistant', assistants.length - 1);
  } else {
    for (let i = 0; i < assistants.length; i += 1) {
      const k = readNotebookTurnKey(assistants[i], 'nb-assistant', i);
      if (k === params.assistantTurnKey) {
        turn = assistants[i];
        turnKey = k;
        break;
      }
    }
  }

  if (!turn) {
    return ctx.fail('selector-missing', 'The requested NotebookLM reply was not found.');
  }

  let markdown = elementToMarkdown(turn);
  if (!markdown) markdown = normalizeForCompare(turn.textContent ?? '');
  const citations = extractCitations(turn);
  if (citations.length > 0) {
    markdown = `${markdown}\n\n### Citations\n${citations.map((c) => `- ${c}`).join('\n')}`;
  }
  const files = discoverStudioCandidates(turn);

  if (!markdown && files.length === 0) {
    ctx.fail('unverified', 'NotebookLM rendered an empty reply.', { turnKey });
  }

  return {
    markdown,
    turnKey,
    textSha256: await sha256Hex(markdown),
    files,
  };
}

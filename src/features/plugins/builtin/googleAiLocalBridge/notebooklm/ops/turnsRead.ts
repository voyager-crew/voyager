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
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText, elementToMarkdown } from '../../shared/siteHelpers';
import {
  STUDIO_ARTIFACT_CARD_SELECTOR,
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
    const card = media.closest(STUDIO_ARTIFACT_CARD_SELECTOR);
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

  // A card that shows its own media or download control is listed above; only
  // cards whose file sits behind their menu get a menu-driven candidate.
  studio.audioCards.forEach((card, index) => {
    if (card.hasOwnDownload || !card.moreButton) return;
    candidates.push({ kind: 'button', label: card.title, controlRef: `nb:audio:${index}` });
  });

  return candidates.slice(0, MAX_FILE_CANDIDATES);
}

const STUDIO_HYDRATE_TIMEOUT_MS = 8_000;

export async function runNotebookLmTurnsRead(
  { ctx }: SiteOpContext,
  params: TurnsReadParams,
): Promise<TurnsReadResult> {
  const assertNotebook = (): void => {
    if (readNotebookLmId() !== params.conversationId) {
      ctx.fail('unverified', 'The NotebookLM tab shows another notebook.', {
        expected: params.conversationId,
        actual: readNotebookLmId(),
      });
    }
  };
  assertNotebook();
  if (hasNotebookLmBusy()) {
    ctx.fail('unverified', 'NotebookLM is still generating a response.', {
      reason: 'still-generating',
    });
  }

  const locate = (): {
    turn: HTMLElement | undefined;
    turnKey: string;
    studioFiles: FileCandidate[];
  } => {
    const assistants = readNotebookAssistantTurns();
    if ('latest' in params) {
      const last = assistants.at(-1);
      if (last) {
        return {
          turn: last,
          turnKey: readNotebookTurnKey(last, 'nb-assistant', assistants.length - 1),
          studioFiles: [],
        };
      }
      return { turn: undefined, turnKey: '', studioFiles: discoverStudioCandidates(document.body) };
    }
    for (let i = 0; i < assistants.length; i += 1) {
      const k = readNotebookTurnKey(assistants[i], 'nb-assistant', i);
      if (k === params.assistantTurnKey) {
        return { turn: assistants[i], turnKey: k, studioFiles: [] };
      }
    }
    return { turn: undefined, turnKey: '', studioFiles: [] };
  };

  let found = locate();
  if (!found.turn && found.studioFiles.length === 0 && 'latest' in params) {
    const hydrated = await ctx.waitFor(
      () => {
        // The person may switch notebooks in this tab while Studio loads.
        ctx.guard();
        assertNotebook();
        const next = locate();
        return next.turn || next.studioFiles.length > 0 ? next : null;
      },
      {
        timeoutMs: budgetRemaining(ctx, STUDIO_HYDRATE_TIMEOUT_MS),
        minGapMs: 300,
        recheckMs: 300,
      },
    );
    if (hydrated) found = hydrated;
    assertNotebook();
  }

  const { turn, turnKey } = found;
  if (!turn) {
    if ('latest' in params && found.studioFiles.length > 0) {
      const studioFiles = found.studioFiles;
      const markdown = `## NotebookLM Studio (${studioFiles.length} ${studioFiles.length === 1 ? 'artifact' : 'artifacts'})\n\n${studioFiles
        .map((file, i) => `${i + 1}. ${file.label}`)
        .join('\n')}`;
      return {
        markdown,
        turnKey: 'nb-studio',
        textSha256: await sha256Hex(markdown),
        files: studioFiles,
      };
    }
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

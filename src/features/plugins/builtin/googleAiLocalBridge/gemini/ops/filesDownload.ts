/**
 * `files.download` (passive) for Gemini Web (`gemini.google.com`):
 * resolves a `FileCandidate` (`media` or `button` with URL), fetches its bytes
 * in page context with `credentials: 'include'`, and uploads via the chunked
 * `BlobWriter` relay.
 */
import type { FilesDownloadParams, FilesDownloadResult } from '@/features/bridge/protocol';
import { generatedImageOwner } from '@/pages/content/watermarkRemover/generatedImageOwner';

import { downloadUrlToBlob } from '../../shared/blobRelay';
import { isRendered, pageCandidateHref, queryAll } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import {
  findAssistantTurnByKey,
  geminiConversationMatches,
  queryGeminiMediaImages,
  readGeminiConversationId,
} from '../pageReaders';

function resolveCandidateSource(
  turn: HTMLElement,
  candidate: FilesDownloadParams['candidate'],
): { href: string | null; element: HTMLElement | null } {
  const indexMatch = /^media:(?:img|av):(\d+)$/.exec(candidate.controlRef);
  if (indexMatch) {
    const idx = Number(indexMatch[1]);
    const el: HTMLElement | null =
      (candidate.controlRef.startsWith('media:img:')
        ? queryGeminiMediaImages(turn)[idx]
        : queryAll<HTMLElement>(turn, 'audio, video').filter(isRendered)[idx]) ?? null;
    const pageHref =
      el?.closest('[data-full-size-image-uri]')?.getAttribute('data-full-size-image-uri')?.trim() ||
      el?.getAttribute('src')?.trim() ||
      el?.querySelector('source')?.getAttribute('src')?.trim() ||
      null;
    return { href: pageCandidateHref(candidate.href, pageHref), element: el };
  }
  const btnMatch = /^btn:(\d+)$/.exec(candidate.controlRef);
  if (btnMatch) {
    const btn = queryAll<HTMLElement>(
      turn,
      'button[aria-label*="下载"], button[aria-label*="Download" i], a[download]',
    )[Number(btnMatch[1])];
    const owner = btn ? generatedImageOwner(btn) : null;
    const siblingMedia =
      (owner ?? btn?.closest('single-image, .attachment-container'))?.querySelector<HTMLElement>(
        'img, audio, video',
      ) ?? null;
    const pageHref =
      (btn instanceof HTMLAnchorElement && btn.href ? btn.href : null) ??
      siblingMedia?.getAttribute('src')?.trim() ??
      null;
    return { href: pageCandidateHref(candidate.href, pageHref), element: siblingMedia };
  }
  return { href: pageCandidateHref(candidate.href, null), element: null };
}

export async function runGeminiFilesDownload(
  { ctx, blobWriter, fetchMedia }: SiteOpContext,
  params: FilesDownloadParams,
): Promise<FilesDownloadResult> {
  if (!geminiConversationMatches(params.conversationId)) {
    ctx.fail('unverified', 'The tab shows another conversation.', {
      expected: params.conversationId,
      actual: readGeminiConversationId(),
    });
  }

  const found = findAssistantTurnByKey(params.assistantTurnKey);
  if (!found) {
    return ctx.fail('not-found', 'The assistant turn for this download is not on the page.', {
      assistantTurnKey: params.assistantTurnKey,
    });
  }

  const { href, element } = resolveCandidateSource(found.element, params.candidate);
  if (!href) {
    return ctx.fail('unsupported-data', 'The download candidate has no resolvable media URL.', {
      kind: params.candidate.kind,
      controlRef: params.candidate.controlRef,
    });
  }

  return downloadUrlToBlob(
    ctx,
    href,
    params.candidate.label,
    blobWriter,
    'Gemini',
    element,
    fetchMedia,
  );
}

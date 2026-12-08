/**
 * `files.download` (passive) for NotebookLM (`notebook.google.com`):
 * downloads Studio audio/video overviews or artifact files via in-page `blob:`
 * or background `gv.bridge.media.fetch` relay.
 */
import type { FilesDownloadParams, FilesDownloadResult } from '@/features/bridge/protocol';

import { downloadUrlToBlob } from '../../shared/blobRelay';
import { pageCandidateHref } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { readNotebookLmId, readStudioArtifacts } from '../pageReaders';

function resolveNotebookCandidate(params: FilesDownloadParams): {
  href: string | null;
  element: HTMLElement | null;
} {
  const { candidate } = params;
  const studio = readStudioArtifacts();
  const mediaMatch = /^nb:media:(\d+)$/.exec(candidate.controlRef);
  if (mediaMatch) {
    const media = studio.media[Number(mediaMatch[1])] ?? null;
    const pageHref =
      media?.getAttribute('src')?.trim() ??
      media?.querySelector('source')?.getAttribute('src')?.trim() ??
      null;
    return { href: pageCandidateHref(candidate.href, pageHref), element: media };
  }
  const btnMatch = /^nb:btn:(\d+)$/.exec(candidate.controlRef);
  if (btnMatch) {
    const el = studio.downloads[Number(btnMatch[1])];
    const card = el?.closest('.artifact-card, [data-artifact-id], artifact-library > *');
    const siblingMedia = card?.querySelector<HTMLElement>('audio, video') ?? null;
    const pageHref =
      (el instanceof HTMLAnchorElement ? el.getAttribute('href')?.trim() : null) ??
      siblingMedia?.getAttribute('src')?.trim() ??
      null;
    return { href: pageCandidateHref(candidate.href, pageHref), element: siblingMedia };
  }
  return { href: pageCandidateHref(candidate.href, null), element: null };
}

export async function runNotebookLmFilesDownload(
  { ctx, blobWriter, fetchMedia }: SiteOpContext,
  params: FilesDownloadParams,
): Promise<FilesDownloadResult> {
  if (readNotebookLmId() !== params.conversationId) {
    ctx.fail('unverified', 'The NotebookLM tab shows another notebook.', {
      expected: params.conversationId,
      actual: readNotebookLmId(),
    });
  }

  const { href, element } = resolveNotebookCandidate(params);
  if (!href) {
    return ctx.fail('unsupported-data', 'The NotebookLM artifact has no resolvable download URL.', {
      controlRef: params.candidate.controlRef,
    });
  }

  return downloadUrlToBlob(
    ctx,
    href,
    params.candidate.label,
    blobWriter,
    'NotebookLM',
    element,
    fetchMedia,
  );
}

/**
 * `files.download` (passive) for Google Flow (`flow.google.com`):
 * resolves generated image/video URLs (preferring HD/1080p) and downloads via
 * `blob:` / `data:` in-page fetch or `gv.bridge.media.fetch` in background.
 */
import type { FilesDownloadParams, FilesDownloadResult } from '@/features/bridge/protocol';

import { downloadUrlToBlob } from '../../shared/blobRelay';
import { isRendered, pageCandidateHref, queryAll } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { flowAssetContainer, readFlowGeneratedMedia, readFlowProjectId } from '../pageReaders';

function resolveFlowCandidate(params: FilesDownloadParams): {
  href: string | null;
  element: HTMLElement | null;
} {
  const { candidate } = params;
  const all = readFlowGeneratedMedia();
  const mediaMatch = /^flow:media:(\d+)$/.exec(candidate.controlRef);
  if (mediaMatch) {
    const entry = all[Number(mediaMatch[1])];
    return {
      href: pageCandidateHref(candidate.href, entry?.src),
      element: entry?.element ?? null,
    };
  }
  const btnMatch = /^flow:btn:(\d+)$/.exec(candidate.controlRef);
  if (btnMatch) {
    const btns = queryAll<HTMLElement>(
      flowAssetContainer(),
      'button[aria-label*="下载"], button[aria-label*="Download" i], a[download]',
    ).filter(isRendered);
    const btn = btns[Number(btnMatch[1])];
    const card = btn?.closest<HTMLElement>(
      'flow-asset-card, .asset-card, .generation-card, [data-test-id*="asset"], article',
    );
    const media = card?.querySelector<HTMLElement>('video, img') ?? null;
    const pageHref =
      (btn instanceof HTMLAnchorElement ? btn.getAttribute('href')?.trim() : null) ??
      media?.getAttribute('data-hd-src')?.trim() ??
      media?.getAttribute('data-full-size-url')?.trim() ??
      media?.getAttribute('src')?.trim() ??
      media?.querySelector('source')?.getAttribute('src')?.trim() ??
      null;
    return { href: pageCandidateHref(candidate.href, pageHref), element: media };
  }
  return { href: pageCandidateHref(candidate.href, null), element: null };
}

export async function runFlowFilesDownload(
  { ctx, blobWriter, fetchMedia }: SiteOpContext,
  params: FilesDownloadParams,
): Promise<FilesDownloadResult> {
  if (readFlowProjectId() !== params.conversationId) {
    ctx.fail('unverified', 'The Flow tab shows another project.', {
      expected: params.conversationId,
      actual: readFlowProjectId(),
    });
  }

  const { href, element } = resolveFlowCandidate(params);
  if (!href) {
    return ctx.fail('unsupported-data', 'The Flow download candidate has no resolvable URL.', {
      controlRef: params.candidate.controlRef,
    });
  }

  return downloadUrlToBlob(
    ctx,
    href,
    params.candidate.label,
    blobWriter,
    'Google Flow',
    element,
    fetchMedia,
  );
}

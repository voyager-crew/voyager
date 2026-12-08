/**
 * `files.download` (passive) for Flow Music (`www.flowmusic.app`):
 * downloads generated tracks and stems via in-page `blob:` fetch or
 * background `gv.bridge.media.fetch` relay.
 */
import type { FilesDownloadParams, FilesDownloadResult } from '@/features/bridge/protocol';

import { downloadUrlToBlob } from '../../shared/blobRelay';
import { isRendered, pageCandidateHref, queryAll } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import {
  FLOW_MUSIC_SONG_REF_RE,
  flowMusicRouteMatches,
  readAudioElements,
  readAudioSrc,
  readFlowMusicSongLinks,
} from '../pageReaders';

function resolveAudioCandidate(params: FilesDownloadParams): {
  href: string | null;
  element: HTMLElement | null;
} {
  const { candidate } = params;
  const audioMatch = /^fm:audio:(\d+)$/.exec(candidate.controlRef);
  if (audioMatch) {
    const audio = readAudioElements()[Number(audioMatch[1])] ?? null;
    const pageHref = audio ? readAudioSrc(audio) : null;
    return { href: pageCandidateHref(candidate.href, pageHref), element: audio };
  }
  const songMatch = FLOW_MUSIC_SONG_REF_RE.exec(candidate.controlRef);
  if (songMatch) {
    const songId = songMatch[1].toLowerCase();
    const song = readFlowMusicSongLinks().find((link) => link.songId.toLowerCase() === songId);
    // Only the address the page loaded for this song, never the caller's.
    return { href: song?.audioUrl ?? null, element: null };
  }
  const btnMatch = /^fm:btn:(\d+)$/.exec(candidate.controlRef);
  if (btnMatch) {
    const els = queryAll<HTMLElement>(
      document,
      'a[download], button[aria-label*="Download" i], button[aria-label*="下载"], a[href*=".mp3"], a[href*=".wav"]',
    ).filter(isRendered);
    const el = els[Number(btnMatch[1])];
    const trackCard = el?.closest<HTMLElement>('.track-card, [data-testid*="track"], article');
    const siblingAudio = trackCard?.querySelector<HTMLAudioElement>('audio') ?? null;
    const pageHref =
      (el instanceof HTMLAnchorElement ? el.getAttribute('href')?.trim() : null) ??
      (siblingAudio ? readAudioSrc(siblingAudio) : null) ??
      null;
    return { href: pageCandidateHref(candidate.href, pageHref), element: siblingAudio };
  }
  return { href: pageCandidateHref(candidate.href, null), element: null };
}

export async function runFlowMusicFilesDownload(
  { ctx, blobWriter, fetchMedia }: SiteOpContext,
  params: FilesDownloadParams,
): Promise<FilesDownloadResult> {
  if (!flowMusicRouteMatches(params.conversationId)) {
    ctx.fail('unverified', 'The Flow Music tab shows another session.', {
      expected: params.conversationId,
    });
  }

  const { href, element } = resolveAudioCandidate(params);
  if (!href && FLOW_MUSIC_SONG_REF_RE.test(params.candidate.controlRef)) {
    return ctx.fail(
      'unsupported-data',
      'Flow Music has not loaded this track yet. Play it once on the page, then try again.',
      { controlRef: params.candidate.controlRef },
    );
  }
  if (!href) {
    return ctx.fail('unsupported-data', 'The Flow Music candidate has no resolvable audio URL.', {
      controlRef: params.candidate.controlRef,
    });
  }

  return downloadUrlToBlob(
    ctx,
    href,
    params.candidate.label,
    blobWriter,
    'Flow Music',
    element,
    fetchMedia,
  );
}

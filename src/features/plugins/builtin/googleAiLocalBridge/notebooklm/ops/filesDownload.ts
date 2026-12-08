/**
 * `files.download` (passive) for NotebookLM (`notebook.google.com`):
 * downloads Studio audio/video overviews or artifact files via in-page `blob:`
 * or background `gv.bridge.media.fetch` relay.
 */
import type { FilesDownloadParams, FilesDownloadResult } from '@/features/bridge/protocol';

import { downloadUrlToBlob } from '../../shared/blobRelay';
import { pageCandidateHref } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  readNotebookLmAudioResourceUrls,
  readNotebookLmId,
  readStudioArtifacts,
} from '../pageReaders';

const AUDIO_RESOURCE_TIMEOUT_MS = 6_000;

async function resolveStudioAudioCardUrl(
  ctx: SiteOpContext['ctx'],
  idx: number,
  callerHref: string | undefined,
): Promise<{ href: string | null; element: HTMLElement | null }> {
  const card = readStudioArtifacts().audioCards[idx] ?? null;
  if (!card) return { href: null, element: null };

  const before = new Set(readNotebookLmAudioResourceUrls());
  card.playButton.click();
  const discovered = await ctx.waitFor(
    () => {
      const fresh = readNotebookLmAudioResourceUrls().find((u) => !before.has(u));
      return fresh ?? null;
    },
    {
      timeoutMs: budgetRemaining(ctx, AUDIO_RESOURCE_TIMEOUT_MS),
      minGapMs: 250,
      recheckMs: 250,
    },
  );
  // Pause playback after capturing the stream URL so background audio does not linger.
  const pauseBtn = card.card.querySelector<HTMLElement>(
    'button[aria-label*="暂停"], button[aria-label*="Pause" i]',
  );
  pauseBtn?.click();
  for (const media of document.querySelectorAll<HTMLMediaElement>('audio, video')) {
    media.pause();
  }
  const pageHref = discovered ?? readNotebookLmAudioResourceUrls().at(-1) ?? null;
  return { href: pageCandidateHref(callerHref, pageHref), element: card.card };
}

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

  const audioCardMatch = /^nb:audio:(\d+)$/.exec(params.candidate.controlRef);
  if (audioCardMatch) {
    const idx = Number(audioCardMatch[1]);
    const card = readStudioArtifacts().audioCards[idx] ?? null;
    if (!card) {
      return ctx.fail(
        'unsupported-data',
        'The NotebookLM artifact has no resolvable download URL.',
        {
          controlRef: params.candidate.controlRef,
        },
      );
    }
    const hasMoreMenu = Array.from(card.card.querySelectorAll<HTMLElement>('button')).some((b) =>
      /更多|more_vert|\bmore\b/i.test(
        `${b.getAttribute('aria-label') ?? ''} ${b.textContent ?? ''}`,
      ),
    );
    // Prefer background MAIN-world menu capture so hidden tabs resolve without audio playback.
    if (hasMoreMenu) {
      const captured = await fetchMedia(ctx, '', params.candidate.label, {
        studioAudioCardIndex: idx,
      });
      if (captured) return captured;
    }
  }

  const { href, element } = audioCardMatch
    ? await resolveStudioAudioCardUrl(ctx, Number(audioCardMatch[1]), params.candidate.href)
    : resolveNotebookCandidate(params);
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

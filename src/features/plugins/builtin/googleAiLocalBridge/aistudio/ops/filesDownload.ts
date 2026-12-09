/**
 * `files.download` (passive) for AI Studio: the media a `turns.read`
 * candidate names, read in the page from its blob: or data: URL. Never the
 * Download buttons, which save straight into the person's Downloads folder.
 */
import type { FilesDownloadParams, FilesDownloadResult } from '@/features/bridge/protocol';

import { downloadUrlToBlob } from '../../shared/blobRelay';
import type { SiteOpContext } from '../../shared/runtime';
import { aiStudioRouteMatches } from '../pageReaders';
import { readAiStudioSong, readReplyEndingAt, readReplyMedia } from '../turnReaders';

const MEDIA_REF_RE = /^aistudio:(img|video):(.+):(\d+)$/;
const SONG_REF_RE = /^aistudio:(music-.+)$/;

function resolve(
  params: FilesDownloadParams,
): { readonly src: string; readonly element: HTMLElement | null } | null {
  const ref = params.candidate.controlRef;
  const song = SONG_REF_RE.exec(ref);
  if (song) {
    const current = readAiStudioSong();
    return current && current.key === song[1] ? { src: current.src, element: null } : null;
  }
  const media = MEDIA_REF_RE.exec(ref);
  if (!media) return null;
  const reply = readReplyEndingAt(params.assistantTurnKey) ?? [];
  const found = readReplyMedia(reply).find((item) => item.controlRef === ref);
  return found ? { src: found.src, element: found.element } : null;
}

export async function runAiStudioFilesDownload(
  { ctx, blobWriter }: SiteOpContext,
  params: FilesDownloadParams,
): Promise<FilesDownloadResult> {
  if (!aiStudioRouteMatches(params.conversationId)) {
    ctx.fail('unverified', 'The AI Studio tab shows another prompt.', {
      expected: params.conversationId,
    });
  }
  const found = resolve(params);
  if (!found) {
    return ctx.fail('not-found', 'The AI Studio media is no longer on the page.', {
      controlRef: params.candidate.controlRef,
    });
  }
  if (!/^(?:blob|data):/i.test(found.src)) {
    return ctx.fail('unsupported-data', 'AI Studio media had an unexpected address.', {
      scheme: found.src.split(':')[0],
    });
  }
  return downloadUrlToBlob(
    ctx,
    found.src,
    params.candidate.label,
    blobWriter,
    'AI Studio',
    found.element,
  );
}

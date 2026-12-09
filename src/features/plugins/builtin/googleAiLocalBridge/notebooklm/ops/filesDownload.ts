/**
 * `files.download` for NotebookLM (`notebook.google.com`): downloads Studio
 * audio/video overviews or artifact files via in-page `blob:` or the background
 * `gv.bridge.media.fetch` relay.
 *
 * A Studio audio card shows no address: its menu's Download item opens one. That
 * candidate (`nb:audio:N`) runs under a page lease: it opens that card's menu,
 * marks the menu's Download item, and the background clicks only that item and
 * fetches the NotebookLM media address it opens.
 */
import type { FilesDownloadParams, FilesDownloadResult } from '@/features/bridge/protocol';
import { STUDIO_CAPTURE_ATTR } from '@/features/bridge/runtimeMessages';

import { downloadUrlToBlob } from '../../shared/blobRelay';
import { pageCandidateHref } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  STUDIO_ARTIFACT_CARD_SELECTOR,
  findMenuDownloadItem,
  findMenuOpenedBy,
  readNotebookLmId,
  readOpenMenuPanels,
  readStudioArtifacts,
} from '../pageReaders';

const MENU_OPEN_TIMEOUT_MS = 3_000;

function captureNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Close the menu `trigger` opened, if it is still open. Cleanup runs even after a stop. */
function closeMenuOpenedBy(trigger: HTMLElement, panelsBefore: ReadonlySet<HTMLElement>): void {
  const panel = findMenuOpenedBy(trigger, panelsBefore);
  if (!panel) return;
  panel.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }),
  );
}

async function downloadStudioAudioCard(
  { ctx, fetchMedia }: SiteOpContext,
  params: FilesDownloadParams,
  index: number,
): Promise<FilesDownloadResult> {
  const { controlRef, label } = params.candidate;
  const card = readStudioArtifacts().audioCards[index];
  // The index alone could name another card once the Studio list changes.
  if (!card || card.title !== label) {
    return ctx.fail('unsupported-data', 'The NotebookLM audio card changed since it was read.', {
      controlRef,
    });
  }
  const trigger = card.moreButton;
  if (!trigger) {
    return ctx.fail('unsupported-data', 'The NotebookLM audio card has no download menu.', {
      controlRef,
    });
  }

  const panelsBefore = new Set(readOpenMenuPanels());
  ctx.click(trigger);
  try {
    const item = await ctx.waitFor(
      () => {
        ctx.guard();
        const panel = findMenuOpenedBy(trigger, panelsBefore);
        return panel ? findMenuDownloadItem(panel) : null;
      },
      { timeoutMs: budgetRemaining(ctx, MENU_OPEN_TIMEOUT_MS), minGapMs: 100, recheckMs: 100 },
    );
    if (!item) {
      return ctx.fail(
        'selector-missing',
        "The NotebookLM audio card's menu has no Download item.",
        {
          controlRef,
        },
      );
    }

    const nonce = captureNonce();
    const unmark = (): void => {
      if (item.getAttribute(STUDIO_CAPTURE_ATTR) === nonce)
        item.removeAttribute(STUDIO_CAPTURE_ATTR);
    };
    // Removing the mark stops the background's capture when the op is stopped.
    ctx.signal.addEventListener('abort', unmark, { once: true });
    item.setAttribute(STUDIO_CAPTURE_ATTR, nonce);
    try {
      ctx.guard();
      const file = await fetchMedia(ctx, '', label, { studioCaptureNonce: nonce });
      if (!file) {
        return ctx.fail('unsupported-data', 'The NotebookLM audio card could not be downloaded.', {
          controlRef,
        });
      }
      return file;
    } finally {
      ctx.signal.removeEventListener('abort', unmark);
      unmark();
    }
  } finally {
    closeMenuOpenedBy(trigger, panelsBefore);
  }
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
    const card = el?.closest(STUDIO_ARTIFACT_CARD_SELECTOR);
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
  opContext: SiteOpContext,
  params: FilesDownloadParams,
): Promise<FilesDownloadResult> {
  const { ctx, blobWriter, fetchMedia } = opContext;
  if (readNotebookLmId() !== params.conversationId) {
    ctx.fail('unverified', 'The NotebookLM tab shows another notebook.', {
      expected: params.conversationId,
      actual: readNotebookLmId(),
    });
  }

  const audioCardMatch = /^nb:audio:(\d+)$/.exec(params.candidate.controlRef);
  if (audioCardMatch) {
    return downloadStudioAudioCard(opContext, params, Number(audioCardMatch[1]));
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

/**
 * `composer.attach` (leased) for Flow Music (`www.flowmusic.app`):
 * routes audio blobs to `input[type="file"][aria-label="Upload audio file"]`
 * and image blobs to `input[type="file"][aria-label="Upload image file"]`.
 */
import type { ComposerAttachParams, ComposerAttachResult } from '@/features/bridge/protocol';

import { isRendered, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { ComposerActivity, SiteOpContext } from '../../shared/runtime';
import {
  RECENT_INPUT_MS,
  chipMatchesName,
  injectFilesIntoInput,
  pullBlobsAsFiles,
} from '../../shared/siteHelpers';
import {
  findFlowMusicComposerField,
  findFlowMusicFileInput,
  flowMusicComposerRootOf,
  hasFlowMusicBusy,
  readFlowMusicAttachmentChips,
  readFlowMusicDraft,
} from '../pageReaders';

const COMPOSER_TIMEOUT_MS = 10_000;
const PREVIEW_TIMEOUT_MS = 20_000;

function inputKindFor(file: File): 'audio' | 'image' | 'any' {
  if (file.type.startsWith('audio/') || /\.(?:mp3|wav|ogg|aac|flac|m4a)$/i.test(file.name)) {
    return 'audio';
  }
  if (file.type.startsWith('image/') || /\.(?:png|jpe?g|webp|gif)$/i.test(file.name)) {
    return 'image';
  }
  return 'any';
}

function checkComposerFree(
  ctx: SiteOpContext['ctx'],
  field: HTMLElement,
  activity: ComposerActivity,
): void {
  const root = flowMusicComposerRootOf(field);
  if (readFlowMusicDraft(field) !== '') {
    ctx.fail('composer-busy', 'Flow Music composer holds a draft.', { reason: 'draft' });
  }
  if (readFlowMusicAttachmentChips(root).length > 0) {
    ctx.fail('composer-busy', 'Flow Music composer already holds attachments.', {
      reason: 'attachments',
    });
  }
  if (activity.hadRecentUserInput(RECENT_INPUT_MS)) {
    ctx.fail('composer-busy', 'The person is using Flow Music composer.', {
      reason: 'recent-input',
    });
  }
  if (hasFlowMusicBusy()) {
    ctx.fail('composer-busy', 'Flow Music is currently generating.', { reason: 'generating' });
  }
}

export async function runFlowMusicComposerAttach(
  { ctx, activity, readChunk }: SiteOpContext,
  params: ComposerAttachParams,
): Promise<ComposerAttachResult> {
  const field = await ctx.waitFor(() => findFlowMusicComposerField(), {
    timeoutMs: budgetRemaining(ctx, COMPOSER_TIMEOUT_MS),
  });
  if (!field) return ctx.fail('selector-missing', 'Flow Music composer was not found.');
  checkComposerFree(ctx, field, activity);

  const { files, totalBytes } = await pullBlobsAsFiles(ctx, params.blobs, readChunk);
  if (!field.isConnected) ctx.fail('selector-missing', 'Flow Music composer went away.');
  checkComposerFree(ctx, field, activity);

  const grouped = new Map<HTMLInputElement, File[]>();
  for (const file of files) {
    const input = findFlowMusicFileInput(inputKindFor(file));
    if (!input) {
      return ctx.fail('selector-missing', `No file input found for ${file.name} in Flow Music.`);
    }
    const bucket = grouped.get(input) ?? [];
    bucket.push(file);
    grouped.set(input, bucket);
  }

  for (const [input, group] of grouped) {
    injectFilesIntoInput(ctx, input, group, 'Flow Music');
  }
  ctx.endPageEvents();

  const root = flowMusicComposerRootOf(field);
  const names = files.map((f) => f.name);
  const shown = await ctx.waitFor(
    () => {
      const chips = readFlowMusicAttachmentChips(root);
      const missing = names.filter((n) => !chips.some((c) => chipMatchesName(c, n)));
      const busy = queryAll<HTMLElement>(root, '[role="progressbar"], .uploading').some(isRendered);
      return missing.length === 0 && !busy ? true : null;
    },
    { timeoutMs: budgetRemaining(ctx, PREVIEW_TIMEOUT_MS) },
  );
  if (!shown) {
    return ctx.fail('attachment-rejected', 'Flow Music did not confirm the uploaded attachments.');
  }

  return {
    attached: names.map((name) => ({ name, method: 'input' })),
    evidence: { files: names.length, bytes: totalBytes },
  };
}

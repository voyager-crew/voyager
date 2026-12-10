/**
 * `composer.attach` (leased) for AI Studio: the add-media button's hidden
 * file input (`data-test-upload-file-input`), given the files through a
 * DataTransfer. The music page takes images only.
 */
import type { ComposerAttachParams, ComposerAttachResult } from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { RECENT_INPUT_MS, injectFilesIntoInput, pullBlobsAsFiles } from '../../shared/siteHelpers';
import {
  aiStudioComposerRootOf,
  findAiStudioComposerField,
  isAiStudioRunning,
} from '../pageReaders';
import { failOnPaymentGate } from './conversationReady';

const COMPOSER_TIMEOUT_MS = 10_000;
const PREVIEW_TIMEOUT_MS = 30_000;
const MEDIA_ITEMS =
  '.prompt-media-list > *, ms-media-chip, ms-prompt-media, [class*="media-item"], [class*="file-chip"], img, video, audio';

function acceptsFile(accept: string, file: File): boolean {
  const rules = accept
    .split(',')
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean);
  if (rules.length === 0) return true;
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return rules.some((rule) =>
    rule.startsWith('.')
      ? name.endsWith(rule)
      : rule.endsWith('/*')
        ? type.startsWith(rule.slice(0, -1))
        : type === rule,
  );
}

/** Media previews in the composer, plus text naming a file, so a new upload shows either way. */
function attachmentSignals(root: HTMLElement, names: readonly string[]): number {
  const items = queryAll<HTMLElement>(root, MEDIA_ITEMS).filter(isRendered).length;
  const text = normalizeForCompare(
    [
      root.textContent ?? '',
      ...queryAll<Element>(root, '[title], [aria-label], img[alt]').map(
        (el) =>
          `${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('alt') ?? ''}`,
      ),
    ].join(' '),
  ).toLowerCase();
  return items + names.filter((name) => text.includes(name.toLowerCase())).length;
}

export async function runAiStudioComposerAttach(
  { ctx, activity, readChunk }: SiteOpContext,
  params: ComposerAttachParams,
): Promise<ComposerAttachResult> {
  failOnPaymentGate(ctx);
  const field = await ctx.waitFor(findAiStudioComposerField, {
    timeoutMs: budgetRemaining(ctx, COMPOSER_TIMEOUT_MS),
  });
  if (!field) return ctx.fail('selector-missing', 'The AI Studio composer was not found.');
  if (isAiStudioRunning()) {
    ctx.fail('composer-busy', 'AI Studio is still running a prompt.', { reason: 'generating' });
  }
  if (activity.hadRecentUserInput(RECENT_INPUT_MS)) {
    ctx.fail('composer-busy', 'The person is using the AI Studio composer.', {
      reason: 'recent-input',
    });
  }
  const root = aiStudioComposerRootOf(field);
  const input = root.querySelector<HTMLInputElement>(
    'ms-add-media-button input[type="file"][data-test-upload-file-input], ms-add-media-button input[type="file"]',
  );
  if (!input) return ctx.fail('selector-missing', 'The AI Studio file input was not found.');

  const { files } = await pullBlobsAsFiles(ctx, params.blobs, readChunk);
  const refused = files.filter((file) => !acceptsFile(input.accept, file)).map((f) => f.name);
  if (refused.length > 0) {
    ctx.fail('attachment-rejected', 'This AI Studio page does not take these files.', {
      refused,
      accept: input.accept.slice(0, 200),
    });
  }
  const names = files.map((file) => file.name);
  const before = attachmentSignals(root, names);
  injectFilesIntoInput(ctx, input, files, 'AI Studio');
  const shown = await ctx.waitFor(() => (attachmentSignals(root, names) > before ? true : null), {
    timeoutMs: budgetRemaining(ctx, PREVIEW_TIMEOUT_MS),
    recheckMs: 250,
  });
  return {
    attached: names.map((name) => ({ name, method: 'input' as const })),
    // The preview's markup was not surveyed; the send still waits for Run to enable.
    evidence: { previewSeen: shown === true, count: names.length },
  };
}

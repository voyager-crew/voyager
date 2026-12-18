/**
 * `composer.attach` (leased) for Gemini Web (`gemini.google.com`):
 * fetches blobs chunk-by-chunk from the background, verifies size & sha256,
 * injects into Gemini's file input (`input[type="file"]`) or dispatches a
 * `DataTransfer` paste onto `.ql-editor`, and waits for preview chips to settle.
 */
import type {
  AttachMethod,
  ComposerAttachParams,
  ComposerAttachResult,
} from '@/features/bridge/protocol';

import { fetchBlobFile } from '../../shared/blobRelay';
import { isEnabledButton, isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { ComposerActivity, SiteOpContext } from '../../shared/runtime';
import {
  findGeminiComposerField,
  findGeminiSendControl,
  geminiComposerRootOf,
  isGeminiComposerSettling,
  hasGeminiStopControl,
  hasGeminiUploadBusy,
  readComposerDraft,
  readGeminiAttachmentChips,
  isGeminiTempChatUnconfirmed,
  wasGeminiTempChatRequested,
} from '../pageReaders';
import { createComposerExpander } from './collapsedComposer';
import { RECENT_INPUT_MS } from './composerSend';
import { waitForGeminiPageLoad } from './pageLoad';

const COMPOSER_TIMEOUT_MS = 10_000;
const PREVIEW_TIMEOUT_MS = 25_000;
const SETTLE_MS = 1_500;
const CARD_LOST_MS = 3_000;
const PROGRESS_EVERY_MS = 5_000;
const CLOCK_RECHECK_MS = 250;

function findGeminiFileInput(root: HTMLElement): HTMLInputElement | null {
  const inRoot = queryAll<HTMLInputElement>(root, 'input[type="file"]');
  if (inRoot.length > 0) return inRoot[0];
  const inDoc = queryAll<HTMLInputElement>(
    document,
    'xap-file-uploader input[type="file"], input[type="file"]',
  );
  return inDoc[0] ?? null;
}

function checkComposerFree(
  ctx: SiteOpContext['ctx'],
  field: HTMLElement,
  activity: ComposerActivity,
): void {
  const root = geminiComposerRootOf(field);
  if (readComposerDraft(field) !== '') {
    ctx.fail('composer-busy', 'The composer holds a draft.', { reason: 'draft' });
  }
  if (readGeminiAttachmentChips(root).length > 0) {
    ctx.fail('composer-busy', 'The composer already holds attachments.', {
      reason: 'attachments',
    });
  }
  if (activity.hadRecentUserInput(RECENT_INPUT_MS)) {
    ctx.fail('composer-busy', 'The person is using the composer.', { reason: 'recent-input' });
  }
  if (hasGeminiStopControl()) {
    ctx.fail('composer-busy', 'Gemini is still writing a reply.', { reason: 'generating' });
  }
}

function chipsNameFile(chips: readonly HTMLElement[], fileName: string): boolean {
  const needle = normalizeForCompare(fileName).toLowerCase();
  return chips.some((chip) => {
    const label = normalizeForCompare(
      [
        chip.textContent,
        chip.getAttribute('aria-label'),
        chip.getAttribute('title'),
        chip.querySelector('img')?.getAttribute('alt'),
      ]
        .filter(Boolean)
        .join(' '),
    ).toLowerCase();
    return label.includes(needle);
  });
}

function buildPasteEvent(transfer: DataTransfer): Event {
  if (typeof ClipboardEvent === 'function') {
    const ev = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: transfer,
    });
    if (ev.clipboardData?.files?.length === transfer.files.length) return ev;
    Object.defineProperty(ev, 'clipboardData', { value: transfer });
    return ev;
  }
  const ev = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: transfer });
  return ev;
}

export async function runGeminiComposerAttach(
  { ctx, activity, readChunk }: SiteOpContext,
  params: ComposerAttachParams,
): Promise<ComposerAttachResult> {
  const names = params.blobs.map((blob) => blob.name);
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) {
    ctx.fail('bad-request', 'Attachment names must differ.', { names });
  }

  const expander = createComposerExpander(ctx);
  const findField = async (): Promise<HTMLElement> => {
    const found = await ctx.waitFor(
      expander.probe(() => {
        const candidate = findGeminiComposerField();
        return candidate && !isGeminiComposerSettling(candidate) ? candidate : null;
      }),
      { timeoutMs: budgetRemaining(ctx, COMPOSER_TIMEOUT_MS) },
    );
    if (!found) return ctx.fail('selector-missing', 'The Gemini composer was not found.');
    checkComposerFree(ctx, found, activity);
    return found;
  };
  // Fail fast before the transfer; the composer is found again once the page has loaded.
  await findField();

  const total = params.blobs.reduce((sum, b) => sum + b.size, 0);
  let done = 0;
  const files: File[] = [];
  for (const blob of params.blobs) {
    const before = done;
    files.push(
      await fetchBlobFile(ctx, blob, readChunk, (bytes) => {
        done = before + bytes;
        ctx.progress({ phase: 'transfer', bytes: done, total });
      }),
    );
  }

  // Like the send button's click, an input or paste before `load` can be dropped, and
  // Gemini can replace the composer while it loads.
  await waitForGeminiPageLoad(ctx);
  const field = await findField();
  const root = geminiComposerRootOf(field);
  // As for the send: a file for a Temporary Chat must not reach a saved chat.
  if (isGeminiTempChatUnconfirmed(wasGeminiTempChatRequested())) {
    ctx.fail('mode-unavailable', 'Gemini Temporary Chat turned off before the files went in.', {
      reason: 'temp-chat-unconfirmed',
    });
  }

  const fileInput = params.method === 'paste' ? null : findGeminiFileInput(root);
  if (params.method === 'input' && !fileInput) {
    ctx.fail('selector-missing', 'No file input was found in Gemini composer.');
  }

  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);

  let usedMethod: AttachMethod;
  if (fileInput) {
    if (files.length > 1 && !fileInput.multiple) {
      ctx.fail('selector-missing', 'The Gemini file input takes one file at a time.');
    }
    ctx.guard();
    fileInput.files = transfer.files;
    if (fileInput.files?.length !== files.length) {
      ctx.fail('unverified', 'The file input did not take the files.', { stage: 'input' });
    }
    ctx.dispatch(fileInput, new Event('input', { bubbles: true }));
    ctx.dispatch(fileInput, new Event('change', { bubbles: true }));
    usedMethod = 'input';
  } else {
    ctx.guard();
    field.focus();
    ctx.dispatch(field, buildPasteEvent(transfer));
    usedMethod = 'paste';
  }

  ctx.endPageEvents();
  const dispatchedAt = ctx.now();

  const view = () => {
    const chips = readGeminiAttachmentChips(root);
    const missing = names.filter((name) => !chipsNameFile(chips, name));
    const busy = hasGeminiUploadBusy(root);
    const sendBtn = findGeminiSendControl(field);
    const sendReady = !sendBtn || (isRendered(sendBtn) && isEnabledButton(sendBtn));
    return { missing, chipCount: chips.length, busy, sendReady };
  };

  const shown = await ctx.waitFor(() => (view().missing.length === 0 ? true : null), {
    timeoutMs: budgetRemaining(ctx, PREVIEW_TIMEOUT_MS),
  });
  if (!shown) {
    ctx.fail('attachment-rejected', 'Gemini did not accept the attachment.', {
      missing: view().missing,
      method: usedMethod,
    });
  }
  const previewMs = ctx.now() - dispatchedAt;

  let stableSince: number | null = null;
  let lostSince: number | null = null;
  let lastProgressAt = ctx.now();
  let busySeen = false;
  let last = view();

  const settled = await ctx.waitFor(
    () => {
      const at = ctx.now();
      last = view();
      busySeen ||= last.busy;
      if (last.missing.length > 0) {
        lostSince ??= at;
        if (at - lostSince >= CARD_LOST_MS) return { rejected: true as const };
      } else {
        lostSince = null;
      }
      if (at - lastProgressAt >= PROGRESS_EVERY_MS) {
        lastProgressAt = at;
        ctx.progress({ phase: 'uploading', elapsedMs: at - dispatchedAt, busy: last.busy });
      }
      const ready = last.missing.length === 0 && !last.busy;
      if (!ready) {
        stableSince = null;
        return null;
      }
      stableSince ??= at;
      return at - stableSince >= SETTLE_MS ? { rejected: false as const } : null;
    },
    { timeoutMs: budgetRemaining(ctx, 60_000), recheckMs: CLOCK_RECHECK_MS },
  );

  const evidence = {
    files: names.length,
    bytes: total,
    method: usedMethod,
    previewMs,
    busySeen,
    sendReady: last.sendReady,
    missing: last.missing,
  };
  if (settled?.rejected) {
    ctx.fail('attachment-rejected', 'Gemini dropped the attachment.', evidence);
  }
  if (!settled) {
    ctx.fail(last.busy ? 'timeout' : 'unverified', 'The upload could not be confirmed.', {
      ...evidence,
      partial: true,
    });
  }

  return {
    attached: names.map((name) => ({ name, method: usedMethod })),
    evidence: { ...evidence, settledMs: ctx.now() - dispatchedAt },
  };
}

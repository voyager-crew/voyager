/**
 * `composer.attach` & `project.upload` (leased) for NotebookLM (`notebook.google.com`).
 * Uploads source files via `source-picker` / `button[aria-label="添加来源"]` + `input[type="file"]`.
 */
import type {
  BlobRef,
  ComposerAttachParams,
  ComposerAttachResult,
  ProjectUploadParams,
  ProjectUploadResult,
} from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { injectFilesIntoInput, pullBlobsAsFiles } from '../../shared/siteHelpers';
import {
  findAddSourceButton,
  findNotebookSourceFileInput,
  hasNotebookSourceUploadBusy,
  isButtonClickable,
  isNotebookUuid,
  readNotebookLmId,
  readNotebookSourceFiles,
} from '../pageReaders';

const UPLOAD_TIMEOUT_MS = 30_000;
const SETTLE_MS = 1_000;

async function ensureSourceFileInput(ctx: SiteOpContext['ctx']): Promise<HTMLInputElement> {
  const existing = findNotebookSourceFileInput();
  if (existing) return existing;
  const addBtn = findAddSourceButton();
  if (!addBtn || !isButtonClickable(addBtn)) {
    return ctx.fail('selector-missing', 'NotebookLM "Add source" button was not found.');
  }
  ctx.click(addBtn);
  const input = await ctx.waitFor(() => findNotebookSourceFileInput(), {
    timeoutMs: budgetRemaining(ctx, 5_000),
  });
  if (!input) {
    return ctx.fail('selector-missing', 'NotebookLM source file input did not appear.');
  }
  return input;
}

function sourceMatchesName(listedName: string, targetName: string): boolean {
  const a = normalizeForCompare(listedName).toLowerCase();
  const b = normalizeForCompare(targetName).toLowerCase();
  return a === b || a.includes(b);
}

async function uploadSourceBlobs(
  { ctx, readChunk }: SiteOpContext,
  blobs: readonly BlobRef[],
): Promise<{
  names: string[];
  totalBytes: number;
  filesAfter: ReturnType<typeof readNotebookSourceFiles>;
}> {
  const { files, totalBytes } = await pullBlobsAsFiles(ctx, blobs, readChunk);
  const input = await ensureSourceFileInput(ctx);
  injectFilesIntoInput(ctx, input, files, 'NotebookLM');
  ctx.endPageEvents();

  const names = files.map((f) => f.name);
  let stableSince: number | null = null;
  const settled = await ctx.waitFor(
    () => {
      const listed = readNotebookSourceFiles();
      const missing = names.filter((n) => !listed.some((f) => sourceMatchesName(f.name, n)));
      if (missing.length > 0 || hasNotebookSourceUploadBusy()) {
        stableSince = null;
        return null;
      }
      const at = ctx.now();
      stableSince ??= at;
      return at - stableSince >= SETTLE_MS ? listed : null;
    },
    { timeoutMs: budgetRemaining(ctx, UPLOAD_TIMEOUT_MS), recheckMs: 250 },
  );

  if (!settled) {
    return ctx.fail('attachment-rejected', 'NotebookLM did not confirm the uploaded sources.');
  }
  return { names, totalBytes, filesAfter: settled };
}

export async function runNotebookLmComposerAttach(
  context: SiteOpContext,
  params: ComposerAttachParams,
): Promise<ComposerAttachResult> {
  const { names, totalBytes, filesAfter } = await uploadSourceBlobs(context, params.blobs);
  return {
    attached: names.map((name) => ({ name, method: 'input' })),
    evidence: { files: names.length, bytes: totalBytes, sourceCount: filesAfter.length },
  };
}

export async function runNotebookLmProjectUpload(
  context: SiteOpContext,
  params: ProjectUploadParams,
): Promise<ProjectUploadResult> {
  const { ctx } = context;
  if (!isNotebookUuid(params.projectId)) {
    ctx.fail('bad-request', 'NotebookLM projectId must be a valid UUID.', {
      projectId: params.projectId,
    });
  }
  if (readNotebookLmId() !== params.projectId) {
    ctx.fail('unverified', 'The NotebookLM tab shows another notebook.', {
      expected: params.projectId,
      actual: readNotebookLmId(),
    });
  }

  const existing = readNotebookSourceFiles();
  if (existing.some((f) => sourceMatchesName(f.name, params.blob.name))) {
    ctx.fail('bad-request', `The notebook already has a source named ${params.blob.name}.`, {
      name: params.blob.name,
    });
  }

  const { filesAfter, totalBytes } = await uploadSourceBlobs(context, [params.blob]);
  const uploaded =
    filesAfter.find((f) => f.name === params.blob.name) ??
    filesAfter.find((f) => sourceMatchesName(f.name, params.blob.name));

  if (!uploaded) {
    return ctx.fail('unverified', 'Uploaded source did not appear in NotebookLM source list.');
  }

  return {
    projectId: params.projectId,
    uploaded,
    files: filesAfter,
    evidence: { bytes: totalBytes, sourceCount: filesAfter.length },
  };
}

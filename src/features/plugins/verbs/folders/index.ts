/**
 * `folders` primitive: a site's conversation folders, run from data. The
 * site's `site.json` `folders` section says where its sidebar and rows are
 * (`siteData.ts`), the core folder table what is written and where, and the
 * shared site folders runtime (`activate.ts`) does the rest. Gemini and AI
 * Studio, whose folders run over a session the page holds, run their own
 * (`gemini/`, `aistudio/`). Settings apply in place: hiding filed chats never
 * reloads the folders.
 */
import { isRecord } from '@/core/utils/record';
import { type FolderSiteRow, folderSiteForPage } from '@/features/folder/sites/folderSiteTable';

import type { ManifestIssue } from '../../manifest/validate';
import { getPrimitiveContract } from '../contracts';
import type { Primitive } from '../types';

export type FoldersParams = Readonly<Record<string, never>>;

function loadFolders(extension: FolderSiteRow['extension']) {
  if (extension === 'gemini') return import('./gemini/activate');
  if (extension === 'aistudio') return import('./aistudio/activate');
  return import('./activate');
}

export const foldersPrimitive: Primitive<FoldersParams> = {
  contract: getPrimitiveContract('folders')!,

  validateParams(raw: unknown) {
    if (raw !== undefined && !isRecord(raw)) {
      return { success: false, error: [{ path: 'params', message: 'must be an object' }] };
    }
    const issues: ManifestIssue[] = Object.keys(raw ?? {}).map((key) => ({
      path: `params.${key}`,
      message: 'unknown parameter',
    }));
    return issues.length > 0 ? { success: false, error: issues } : { success: true, data: {} };
  },

  activate(scope, _params, context) {
    const { adapter } = context;
    // Before any branch: the site id can come from a remote site.json, and only a page the
    // bundled data gives that site may open its bucket (Gemini's and AI Studio's included).
    const row = adapter?.folders ? folderSiteForPage(adapter.id, location.href) : null;
    if (!adapter?.folders || !row) {
      context.setTargetCounter(() => 0);
      return;
    }
    return loadFolders(row.extension).then(({ startFolders }) => {
      if (scope.isDisposed || !folderSiteForPage(adapter.id, location.href)) return;
      const runtime = startFolders(scope, context.settings, adapter);
      context.setTargetCounter(() => runtime?.onScreen() ?? 0);
      return runtime ?? undefined;
    });
  },
};

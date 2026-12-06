/**
 * Bundled catalog discovery.
 *
 * Layout, one directory per site:
 *
 *   catalog/sites/<site>/site.json                 the adapter as data
 *   catalog/sites/<site>/plugins/<id>/plugin.json  a declarative plugin
 *   catalog/sites/<site>/plugins/<id>/*.css        its style files
 *
 * Everything is found with `import.meta.glob` at build time, so adding a site
 * or a plugin is adding files — there is no hand-maintained mapping table.
 * `marketplace.json` next to this folder is an index kept only for the docs
 * plugin store; a test keeps it in sync with what this module discovers.
 *
 * Gemini and AI Studio live here as data too, but they are not plugin
 * platforms: `NATIVE_SITE_IDS` and `hostPolicy` decide what runs there, and
 * their official plugins remain packaged and are not listed in the store.
 * Every site receives its own guarded locators through the shared catalog.
 *
 * Vite-only: `import.meta.glob` is not available under Bun or Node, so this
 * module stays a thin shell over `loadBundledSites.ts`.
 * `scripts/build-plugin-catalog.ts` reads the same files from disk, and the
 * `create-voyager-plugin` CLI build replaces this module with one fed from disk.
 */
import { logger } from '@/core/services/LoggerService';

import type { SiteAdapter } from '../../types';
import { type BundledSiteEntry, loadBundledSiteAdapters } from './loadBundledSites';

export { type BundledPluginEntry, listBundledPluginEntries } from './bundledPlugins';
export type { BundledSiteEntry } from './loadBundledSites';

// The publisher stamps its site data from the same source revision as every browser build.
const catalogRevision = Number(import.meta.env.VOYAGER_CATALOG_REVISION);

const siteModules = import.meta.glob('./*/site.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

// Non-eager glob: emits zero plugin JSON into this module; only directory keys are inspected.
const promptManagerPluginPaths = import.meta.glob('./*/plugins/prompt-manager/plugin.json', {
  eager: false,
});

const SITE_PATH = /^\.\/([^/]+)\/site\.json$/;
const PROMPT_MANAGER_SITE_PATH = /^\.\/([^/]+)\/plugins\/prompt-manager\/plugin\.json$/;

function catalogRelative(globPath: string): string {
  return `sites/${globPath.replace(/^\.\//, '')}`;
}

export function listBundledSiteEntries(): readonly BundledSiteEntry[] {
  return Object.keys(siteModules)
    .sort()
    .flatMap((path) => {
      const match = SITE_PATH.exec(path);
      return match
        ? [{ siteDir: match[1], path: catalogRelative(path), siteJson: siteModules[path] }]
        : [];
    });
}

/** Site directories that ship a bundled `prompt-manager` plugin manifest. */
export function listPromptManagerSiteDirs(): readonly string[] {
  return Object.keys(promptManagerPluginPaths)
    .sort()
    .flatMap((path) => {
      const match = PROMPT_MANAGER_SITE_PATH.exec(path);
      return match ? [match[1]] : [];
    });
}

/** Validated adapters of every bundled site, in directory order. */
export const BUNDLED_SITE_ADAPTERS: readonly SiteAdapter[] = loadBundledSiteAdapters(
  listBundledSiteEntries(),
  { catalogRevision, onInvalid: (message, details) => logger.error(message, details) },
);

/**
 * The thin-shell adapters in `sites/adapters/` export these by id. A missing or
 * invalid site.json is a packaging error that must fail the test suite rather
 * than hand the runtime a silently different site. The throw happens at module
 * load, so for Gemini and AI Studio it would stop the whole content script:
 * `index.test.ts` is the guard.
 */
export function requireBundledSiteAdapter(id: string): SiteAdapter {
  const adapter = BUNDLED_SITE_ADAPTERS.find((entry) => entry.id === id);
  if (!adapter) throw new Error(`Bundled site adapter "${id}" is missing or invalid`);
  return adapter;
}

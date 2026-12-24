/**
 * Bundled declarative plugin manifests and stylesheets discovered at build time.
 *
 * Kept separate from `catalog/sites/index.ts` so entry points that only need
 * `BUNDLED_SITE_ADAPTERS` (`site.json`, ~25 KB) do not pull all 85 bundled
 * `plugin.json` and `*.css` files (~454 KB) into the shared `registry` chunk.
 */

import { includeSite } from '../../sites/enterprise';

const pluginModules = import.meta.glob('./*/plugins/*/plugin.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const styleModules = import.meta.glob('./*/plugins/*/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export interface BundledPluginEntry {
  readonly siteDir: string;
  /** Directory name under `plugins/`. */
  readonly pluginDir: string;
  /** Catalog-relative path of the manifest, e.g. `sites/claude/plugins/reading-width/plugin.json`. */
  readonly path: string;
  readonly manifestJson: string;
  /** Style files next to the manifest, keyed by file name. */
  readonly styles: Readonly<Record<string, string>>;
}

const PLUGIN_PATH = /^\.\/([^/]+)\/plugins\/([^/]+)\/plugin\.json$/;
const STYLE_PATH = /^\.\/([^/]+)\/plugins\/([^/]+)\/([^/]+\.css)$/;

function catalogRelative(globPath: string): string {
  return `sites/${globPath.replace(/^\.\//, '')}`;
}

let cachedEntries: readonly BundledPluginEntry[] | null = null;

export function listBundledPluginEntries(): readonly BundledPluginEntry[] {
  if (cachedEntries) return cachedEntries;
  const stylesByPlugin = new Map<string, Record<string, string>>();
  for (const [path, css] of Object.entries(styleModules)) {
    const match = STYLE_PATH.exec(path);
    if (!match) continue;
    const key = `${match[1]}/${match[2]}`;
    const styles = stylesByPlugin.get(key) ?? {};
    styles[match[3]] = css;
    stylesByPlugin.set(key, styles);
  }
  cachedEntries = Object.keys(pluginModules)
    .sort()
    .flatMap((path) => {
      const match = PLUGIN_PATH.exec(path);
      if (!match || !includeSite(match[1])) return [];
      return [
        {
          siteDir: match[1],
          pluginDir: match[2],
          path: catalogRelative(path),
          manifestJson: pluginModules[path],
          styles: stylesByPlugin.get(`${match[1]}/${match[2]}`) ?? {},
        },
      ];
    });
  return cachedEntries;
}

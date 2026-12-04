import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { usesCatalogDataStores } from '../../sites/hostPolicy';
import { BUNDLED_SITE_ADAPTERS, listBundledPluginEntries } from './index';

const root = process.cwd();
const sitesDir = resolve(root, 'src/features/plugins/catalog/sites');
const siteIds = readdirSync(sitesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

interface Manifest {
  host_permissions?: string[];
  content_scripts?: { matches: string[] }[];
}
const readJson = (path: string): unknown => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const devManifest = readJson('manifest.dev.json') as Manifest;
const storeManifest = readJson('manifest.json') as Manifest;

/** Every value nested in `value`, depth first, the value itself included. */
function* walk(value: unknown): Generator<unknown> {
  yield value;
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) yield* walk(child);
  }
}

describe('catalog site wiring', () => {
  it('gives the dev build host access to every site, so agents can verify without a click', () => {
    // ChatGPT's access is optional in every manifest, the dev one included
    // (manifestPermissions.test.ts pins the optional list to the store's), and
    // a30446915 granted Claude and DeepSeek in the dev build but left ChatGPT
    // out. Until the owner decides, a dev-build check on ChatGPT needs the
    // person to grant the site once.
    const optionalInDev = new Set(['https://chatgpt.com/*', 'https://chat.openai.com/*']);
    const granted = new Set(devManifest.host_permissions);
    const missing = BUNDLED_SITE_ADAPTERS.flatMap((site) =>
      site.matches
        .filter((pattern) => !granted.has(pattern) && !optionalInDev.has(pattern))
        .map((pattern) => `${site.id}: ${pattern}`),
    );
    expect(missing, 'add these to manifest.dev.json host_permissions').toEqual([]);
  });

  it('keeps plugin sites out of the store manifest: they run on an optional grant', () => {
    const required = new Set([
      ...(storeManifest.host_permissions ?? []),
      ...(storeManifest.content_scripts ?? []).flatMap((entry) => entry.matches),
    ]);
    const pluginSites = BUNDLED_SITE_ADAPTERS.filter((site) => usesCatalogDataStores(site.id));
    expect(pluginSites.length).toBeGreaterThan(0);
    const leaked = pluginSites.flatMap((site) =>
      site.matches.filter((pattern) => required.has(pattern)).map((p) => `${site.id}: ${p}`),
    );
    expect(leaked).toEqual([]);
  });

  it('has a CODEOWNERS line for every site directory', () => {
    const owners = readFileSync(resolve(root, '.github/CODEOWNERS'), 'utf8')
      .split('\n')
      .map((line) => line.trim().split(/\s+/))
      .filter(([path, ...who]) => path && !path.startsWith('#') && who.length > 0)
      .map(([path]) => path);
    const missing = siteIds.filter(
      (id) => !owners.includes(`/src/features/plugins/catalog/sites/${id}/`),
    );
    expect(missing).toEqual([]);
  });

  it('prefixes every class a bundled plugin adds with gv-plugin-<site>-', () => {
    const wrong = listBundledPluginEntries().flatMap((entry) =>
      [...walk(JSON.parse(entry.manifestJson))]
        .filter(
          (node): node is { op: string; className: unknown } =>
            !!node && typeof node === 'object' && (node as { op?: unknown }).op === 'addClass',
        )
        .map((op) => String(op.className))
        .filter((name) => !name.startsWith(`gv-plugin-${entry.siteDir}-`))
        .map((name) => `${entry.path}: ${name}`),
    );
    expect(wrong).toEqual([]);
  });

  it('leaves no scaffold TODO in a catalog manifest', () => {
    const files = [
      ...siteIds.map((id) => `sites/${id}/site.json`),
      ...listBundledPluginEntries().map((entry) => entry.path),
    ];
    const todos = files.filter((path) =>
      [...walk(readJson(`src/features/plugins/catalog/${path}`))].some(
        (node) => typeof node === 'string' && node.includes('TODO'),
      ),
    );
    expect(todos).toEqual([]);
  });
});

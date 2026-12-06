import { logger } from '@/core/services/LoggerService';

import { type BundledPluginEntry, listBundledPluginEntries } from '../catalog/sites';
import { resolveManifestEngine } from '../engineVersion';
import { validateManifest } from '../manifest/validate';
import type { PluginManifest, PluginSource } from '../types';
import { resolveStyleFileContributions } from './styleFiles';

// Keyed by the entries array identity so production calls parse+validate all
// bundled plugins once while test mocks returning fresh arrays stay isolated.
const manifestCache = new WeakMap<
  readonly BundledPluginEntry[],
  Promise<readonly PluginManifest[]>
>();

async function parseBundledEntries(
  entries: readonly BundledPluginEntry[],
): Promise<readonly PluginManifest[]> {
  const manifests: PluginManifest[] = [];
  for (const entry of entries) {
    try {
      const raw = resolveManifestEngine(JSON.parse(entry.manifestJson) as unknown);
      const resolved = await resolveStyleFileContributions(raw, entry.path, async (file) => {
        const css = entry.styles[file];
        if (css === undefined) throw new Error(`${entry.path}: missing bundled CSS ${file}`);
        return css;
      });
      const result = validateManifest(resolved);
      if (result.success) {
        manifests.push(result.data);
      } else {
        logger.warn('Skipping invalid bundled catalog plugin', {
          name: entry.path,
          issues: result.error,
        });
      }
    } catch (error) {
      logger.warn('Failed to load bundled catalog plugin', {
        name: entry.path,
        error: String(error),
      });
    }
  }
  return manifests;
}

/**
 * Plugin source backed by the declarative plugins shipped inside the extension:
 * every `catalog/sites/<site>/plugins/<id>/plugin.json` discovered at build
 * time (see `catalog/sites/index.ts`), with `contributes.styles[].file`
 * inlined from the CSS next to it. This is the offline baseline the per-host
 * remote catalog (`remote/HostCatalogSource`) can update but never replace.
 */
export class BundledCatalogPluginSource implements PluginSource {
  readonly id = 'bundled-catalog';
  readonly kind = 'bundled' as const;

  list(): Promise<readonly PluginManifest[]> {
    const entries = listBundledPluginEntries();
    let pending = manifestCache.get(entries);
    if (!pending) {
      pending = parseBundledEntries(entries);
      manifestCache.set(entries, pending);
    }
    return pending;
  }
}

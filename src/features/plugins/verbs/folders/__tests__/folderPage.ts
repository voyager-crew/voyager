/** Runs a site's bundled folder plugin against an isolated chrome.storage. */
import { vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import type { FolderData } from '@/core/types/folder';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { BundledCatalogPluginSource } from '@/features/plugins/sources/BundledCatalogPluginSource';
import type { PluginSettings } from '@/features/plugins/types';
import { type MemoryStorage, createMemoryStorage, settle } from '@/tests/memoryStorage';

export async function nextPass(): Promise<void> {
  await settle(5);
  await vi.dynamicImportSettled();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await settle(20);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await settle(20);
}

export interface Page {
  readonly memory: MemoryStorage;
  readonly host: PluginHost;
  stored(): FolderData;
  /** Turns the plugin on or off, or changes its settings, as the popup does. */
  setPlugin(enabled: boolean, settings?: PluginSettings): Promise<void>;
  close(): Promise<void>;
}

export function createFolderHarness(site: {
  pluginId: string;
  dataKey: string;
  seed: FolderData;
  guideId?: string;
}) {
  let original: typeof chrome.storage | undefined;

  const pluginsState = (enabled: boolean, settings?: PluginSettings) => ({
    [site.pluginId]: { enabled, installedAt: 1, ...(settings ? { settings } : {}) },
  });

  /** Leaving enabled unset exercises the catalog default, including ChatGPT's opt-out. */
  function installStorage(
    enabled: boolean | undefined,
    settings?: PluginSettings,
    data: FolderData = site.seed,
  ): MemoryStorage {
    const memory = createMemoryStorage();
    original ??= globalThis.chrome.storage;
    globalThis.chrome.storage = memory.api;
    if (site.guideId) memory.values.sync.set(StorageKeys.COACHMARKS_SEEN, [site.guideId]);
    memory.values.local.set(site.dataKey, structuredClone(data));
    if (enabled !== undefined) {
      memory.values.local.set(StorageKeys.PLUGINS_STATE, pluginsState(enabled, settings));
    }
    return memory;
  }

  function restoreStorage(): void {
    if (original) globalThis.chrome.storage = original;
    original = undefined;
  }

  async function openPage(memory: MemoryStorage): Promise<Page> {
    const host = new PluginHost({
      url: location.href,
      sources: [new BundledCatalogPluginSource()],
      doc: document,
      requestCatalogRefresh: () => {},
      isTopFrame: true,
    });
    await host.start();
    return {
      memory,
      host,
      stored: () => memory.values.local.get(site.dataKey) as FolderData,
      setPlugin: async (enabled, settings) => {
        await memory.api.local.set({
          [StorageKeys.PLUGINS_STATE]: pluginsState(enabled, settings),
        });
      },
      close: async () => {
        host.stop();
        await nextPass();
      },
    };
  }

  return { installStorage, restoreStorage, openPage };
}

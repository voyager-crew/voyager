/**
 * Gemini and AI Studio with features owned by their packaged official plugins,
 * on the owner table this build ships (nothing here replaces it): the content
 * start points admit the official plugin instead of starting the native
 * module, and the real bundled catalog, builtin plugins, local source and host
 * decide what runs. The formula runtime is a counter; the stage 3 plugins run
 * their real primitives, stylesheets and the chat width handler; prompt
 * history and input collapse run their real builtin handlers.
 */
import { type Mock, afterEach, beforeAll, beforeEach } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { LocalPluginSource } from '@/features/plugins/local/LocalPluginSource';
import type { LocalPluginRecordMap } from '@/features/plugins/local/localPluginStore';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import type { LegacySettingsSource } from '@/features/plugins/runtime/legacySnapshotFeed';
import { type OfficialAdmissionController } from '@/features/plugins/runtime/officialAdmission';
import { BundledCatalogPluginSource } from '@/features/plugins/sources/BundledCatalogPluginSource';
import type { LegacySettingSnapshot } from '@/features/plugins/storage/legacySettingBindings';

import { registerBuiltinNativeHandlers } from '../pluginNativeRegistration';

export const GEMINI_URL = 'https://gemini.google.com/app/abc';
export const AISTUDIO_URL = 'https://aistudio.google.com/prompts/new_chat';
export const FORMULA_KEY = StorageKeys.FORMULA_COPY_ENABLED;
export const MASTER_KEY = StorageKeys.GV_AISTUDIO_ENABLED;
export const LOCAL_FORMULA = 'local.me.gemini-formula';

/** A local formula plugin as the popup stored it, before the gate re-reads it. */
export const storedLocalFormula: LocalPluginRecordMap = {
  [LOCAL_FORMULA]: {
    manifest: {
      id: LOCAL_FORMULA,
      name: 'My formula copy',
      version: '1.0.0',
      description: 'Click a formula to copy its LaTeX',
      author: 'me',
      category: 'productivity',
      license: 'MIT',
      engine: '>=1.3.0',
      tier: 'declarative',
      matches: ['https://gemini.google.com/*'],
      contributes: { domOps: [{ op: 'native', handler: 'formulaCopy', params: {} }] },
    },
    importedAt: 1,
    updatedAt: 1,
  },
};

export function legacy(snapshot: LegacySettingSnapshot): LegacySettingsSource {
  return { load: async () => snapshot, subscribe: () => () => {} };
}

export function enable(...ids: string[]): void {
  const state = Object.fromEntries(ids.map((id) => [id, { enabled: true, installedAt: 1 }]));
  (chrome.storage.local.get as unknown as Mock).mockResolvedValue({ gvPluginsState: state });
}

export function host(
  url: string,
  admission: OfficialAdmissionController,
  snapshot: LegacySettingSnapshot,
  records: LocalPluginRecordMap = {},
): PluginHost {
  return new PluginHost({
    url,
    sources: [
      new BundledCatalogPluginSource(),
      new LocalPluginSource({ loadRecords: async () => records }),
    ],
    doc: document,
    admission,
    legacySettings: legacy(snapshot),
    requestCatalogRefresh: () => {},
    isTopFrame: true,
  });
}

export function kindOf(pluginHost: PluginHost, id: string): string | undefined {
  const status = pluginHost.getStatuses().find((entry) => entry.id === id);
  if (!status) return undefined;
  if (status.kind === 'no-effect') return 'mounted';
  return status.kind === 'blocked' ? `blocked:${status.blockedReason}` : status.kind;
}

export async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeAll(() => {
  // As the content script does before the host starts: the builtin handlers.
  registerBuiltinNativeHandlers();
});

beforeEach(() => {
  enable(LOCAL_FORMULA);
});

afterEach(() => {
  (chrome.storage.local.get as unknown as Mock).mockReset();
  (chrome.storage.sync.get as unknown as Mock).mockReset();
  (chrome.storage.onChanged.addListener as unknown as Mock).mockClear();
});

export function liveLegacy(initial: LegacySettingSnapshot) {
  let listener: ((changed: LegacySettingSnapshot) => void) | null = null;
  const legacySettings: LegacySettingsSource = {
    load: async () => initial,
    subscribe(callback) {
      listener = callback;
      return () => {
        listener = null;
      };
    },
  };
  return { legacySettings, fire: (changed: LegacySettingSnapshot) => listener?.(changed) };
}

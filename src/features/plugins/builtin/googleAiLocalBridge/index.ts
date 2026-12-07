import { getVoyagerBuildTarget } from '@/core/utils/browser';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import type { PluginSettings, SiteAdapter } from '@/features/plugins/types';

export {
  FLOW_LOCAL_BRIDGE_MANIFEST,
  FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  FLOWMUSIC_LOCAL_BRIDGE_MANIFEST,
  FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
  GEMINI_LOCAL_BRIDGE_MANIFEST,
  GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
  GOOGLE_AI_LOCAL_BRIDGE_MANIFESTS,
  NOTEBOOKLM_LOCAL_BRIDGE_MANIFEST,
  NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
} from './manifests';

function activateStub(scope: PluginScope, key: string, adapter: SiteAdapter | null): void {
  if (getVoyagerBuildTarget() === 'safari') return;
  scope.effect(() => {
    void adapter;
    return () => {};
  }, key);
}

export function activateGeminiLocalBridge(
  scope: PluginScope,
  _settings: PluginSettings = {},
  adapter: SiteAdapter | null = null,
): void {
  activateStub(scope, 'gemini-local-bridge', adapter);
}

export function activateFlowLocalBridge(
  scope: PluginScope,
  _settings: PluginSettings = {},
  adapter: SiteAdapter | null = null,
): void {
  activateStub(scope, 'flow-local-bridge', adapter);
}

export function activateFlowMusicLocalBridge(
  scope: PluginScope,
  _settings: PluginSettings = {},
  adapter: SiteAdapter | null = null,
): void {
  activateStub(scope, 'flowmusic-local-bridge', adapter);
}

export function activateNotebookLmLocalBridge(
  scope: PluginScope,
  _settings: PluginSettings = {},
  adapter: SiteAdapter | null = null,
): void {
  activateStub(scope, 'notebooklm-local-bridge', adapter);
}

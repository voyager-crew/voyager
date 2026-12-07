/**
 * Entry point for Google AI Local Bridge builtin plugins (`gemini`, `flow`,
 * `flowmusic`, `notebooklm`). Exports manifests, the shared runtime/activator
 * primitives for Stage A2-2, and each site's plugin activator.
 */
import { getVoyagerBuildTarget } from '@/core/utils/browser';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import type { PluginSettings, SiteAdapter } from '@/features/plugins/types';

import { GEMINI_BRIDGE_CONFIG } from './gemini';
import { createSiteBridgeActivator } from './shared/runtime';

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

export {
  DETACH_GRACE_MS,
  createGoogleAiBridgeRuntime,
  createSiteBridgeActivator,
} from './shared/runtime';
export type {
  BridgeRuntime,
  ComposerActivity,
  GoogleAiBridgeRuntimeOptions,
  PageHandledOp,
  SiteBridgeConfig,
  SiteOpContext,
  SiteOpHandlers,
} from './shared/runtime';
export {
  createBlobChunkReader,
  createBlobWriter,
  downloadUrlToBlob,
  fetchBlobFile,
  sha256OfBytes,
  uploadBlob,
} from './shared/blobRelay';
export type {
  BlobChunkReader,
  BlobWriter,
  RuntimeSend,
  UploadedFileMeta,
} from './shared/blobRelay';
export {
  GRANT_MARGIN_MS,
  OpFailure,
  OpTermination,
  budgetRemaining,
  createSiteOpContext,
  defaultSiteOpEnvironment,
} from './shared/opContext';
export type { ChallengeKind, OpContext, OpEnvironment } from './shared/opContext';

const activateGeminiRuntime = createSiteBridgeActivator(
  'gemini-local-bridge',
  GEMINI_BRIDGE_CONFIG,
);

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
  activateGeminiRuntime(scope, adapter);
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

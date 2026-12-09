/**
 * Entry point for Google AI Local Bridge builtin plugins (`gemini`, `flow`,
 * `flowmusic`, `notebooklm`, `aistudio`). Exports manifests, the shared runtime/activator
 * primitives for Stage A2-2, and each site's plugin activator.
 */
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import type { PluginSettings, SiteAdapter } from '@/features/plugins/types';

import { AISTUDIO_BRIDGE_CONFIG } from './aistudio';
import { FLOW_BRIDGE_CONFIG } from './flow';
import { FLOWMUSIC_BRIDGE_CONFIG } from './flowmusic';
import { GEMINI_BRIDGE_CONFIG } from './gemini';
import { NOTEBOOKLM_BRIDGE_CONFIG } from './notebooklm';
import { createSiteBridgeActivator } from './shared/runtime';

export {
  AISTUDIO_LOCAL_BRIDGE_MANIFEST,
  AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID,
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
  createMediaFetcher,
  downloadUrlToBlob,
  fetchBlobFile,
  sha256OfBytes,
  uploadBlob,
} from './shared/blobRelay';
export type {
  BlobChunkReader,
  BlobWriter,
  MediaFetcher,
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
const activateFlowRuntime = createSiteBridgeActivator('flow-local-bridge', FLOW_BRIDGE_CONFIG);
const activateFlowMusicRuntime = createSiteBridgeActivator(
  'flowmusic-local-bridge',
  FLOWMUSIC_BRIDGE_CONFIG,
);
const activateNotebookLmRuntime = createSiteBridgeActivator(
  'notebooklm-local-bridge',
  NOTEBOOKLM_BRIDGE_CONFIG,
);

const activateAiStudioRuntime = createSiteBridgeActivator(
  'aistudio-local-bridge',
  AISTUDIO_BRIDGE_CONFIG,
);

export function activateAiStudioLocalBridge(
  scope: PluginScope,
  _settings: PluginSettings = {},
  adapter: SiteAdapter | null = null,
): void {
  activateAiStudioRuntime(scope, adapter);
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
  activateFlowRuntime(scope, adapter);
}

export function activateFlowMusicLocalBridge(
  scope: PluginScope,
  _settings: PluginSettings = {},
  adapter: SiteAdapter | null = null,
): void {
  activateFlowMusicRuntime(scope, adapter);
}

export function activateNotebookLmLocalBridge(
  scope: PluginScope,
  _settings: PluginSettings = {},
  adapter: SiteAdapter | null = null,
): void {
  activateNotebookLmRuntime(scope, adapter);
}

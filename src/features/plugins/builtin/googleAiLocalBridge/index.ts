/**
 * Entry point for Google AI Local Bridge builtin plugins (`gemini`, `flow`,
 * `flowmusic`, `notebooklm`, `aistudio`). Exports manifests, the shared runtime/activator
 * primitives for Stage A2-2, and each site's plugin activator.
 */
export { activateGeminiLocalBridge } from './gemini';
export { activateFlowLocalBridge } from './flow';
export { activateFlowMusicLocalBridge } from './flowmusic';
export { activateNotebookLmLocalBridge } from './notebooklm';
export { activateAiStudioLocalBridge } from './aistudio';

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

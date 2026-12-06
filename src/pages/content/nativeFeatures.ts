import { CleanupPositions } from '@/core/types/cleanupPositions';

import type { NativeFeature } from './featureLifecycle';
import { startPanelShell } from './panelShell/index';
import { startRenderedQuoteStyling } from './quoteReply/renderedQuotes';
import { startSelectionToolbarHost } from './selectionToolbar/host';

/**
 * Permanent page services and unmigrated native features; optional migrated
 * features belong to PluginHost. Site-specific services load dynamically so
 * pages only download and parse code relevant to their host.
 */
export const NATIVE_FEATURES = {
  accountContextBridge: {
    id: 'account-context-bridge',
    position: CleanupPositions.CleanupAccountContextBridge,
    start: async () => (await import('./accountContext')).startAccountContextBridge(),
  },
  chatGptJump: {
    id: 'chatgpt-jump',
    position: CleanupPositions.CleanupChatGptJump,
    start: async () => (await import('./chatGptJump')).startChatGptJump(),
    inertReason:
      'Only top-level ChatGPT pages answer account checks and show inaccessible-star hints.',
  },
  brandTheme: {
    id: 'brand-theme',
    position: CleanupPositions.CleanupBrandTheme,
    start: async () => (await import('./platformTheme')).startBrandTheme(),
    inertReason:
      'Brand accent is inert where no adapter declares one; the light/dark bridge always runs.',
  },
  edgeFinalVersionNotice: {
    id: 'edge-final-version-notice',
    position: CleanupPositions.CleanupEdgeFinalVersionNotice,
    start: async () => (await import('./edgeFinalVersionNotice')).startEdgeFinalVersionNotice(),
    inertReason: 'Only the Edge release channel schedules the notice.',
  },
  remoteAnnouncements: {
    id: 'remote-announcements',
    position: CleanupPositions.CleanupRemoteAnnouncements,
    start: async () => (await import('./remoteAnnouncements/index')).startRemoteAnnouncements(),
  },
  storageQuotaWarning: {
    id: 'storage-quota-warning',
    position: CleanupPositions.CleanupStorageQuotaWarning,
    start: async () => (await import('./storageQuotaWarning')).startStorageQuotaWarningToast(),
  },
  /** Page-resident: the MAIN script cannot be uninstalled, so the optional plugin claim only flips its flag. */
  preventAutoScrollBridge: {
    id: 'prevent-auto-scroll-bridge',
    position: CleanupPositions.CleanupPreventAutoScrollBridge,
    start: async () => (await import('./preventAutoScroll/index')).startPreventAutoScrollBridge(),
  },
  /** The one selection toolbar Quote and Highlight register with; it stops after them. */
  selectionToolbarHost: {
    id: 'selection-toolbar-host',
    position: CleanupPositions.CleanupSelectionToolbarHost,
    start: startSelectionToolbarHost,
  },
  /** Styles quotes already sent, whether or not Quote or Highlight runs. */
  renderedQuoteStyling: {
    id: 'rendered-quote-styling',
    position: CleanupPositions.CleanupRenderedQuoteStyling,
    start: startRenderedQuoteStyling,
  },
  /** Removes stale menu UI while default-model selection is off; never selects a model. */
  defaultModelStarCleanup: {
    id: 'default-model-star-cleanup',
    position: CleanupPositions.CleanupDefaultModel,
    start: async () =>
      (
        await import('./defaultModel/starCleanupPageService')
      ).startDefaultModelStarCleanupPageService(),
  },
  /** Read-only image health and the permanent MAIN bridge outlive either removal switch. */
  watermarkImageHealth: {
    id: 'watermark-image-health',
    position: CleanupPositions.StopWatermarkRemover,
    start: async () => (await import('./watermarkRemover')).startWatermarkImageHealth(),
  },
  nativeHealth: {
    id: 'native-health',
    position: CleanupPositions.CleanupNativeHealth,
    start: async () => (await import('./nativeHealth/index')).startNativeHealth(),
  },
  /** The only page owner of the history timestamp store; timeline, folders and highlights read it. */
  historyTimestampPageService: {
    id: 'history-timestamp-page-service',
    position: CleanupPositions.CleanupHistoryTimestampPageService,
    start: async () =>
      (await import('./timestamp/historyTimestampPageService')).startHistoryTimestampPageService(),
  },
  /** Finishes an accepted first-send handoff even after the fork switch turns off. */
  forkLinkFinisher: {
    id: 'fork-link-finisher',
    position: CleanupPositions.CleanupForkLinkFinisher,
    start: async () => (await import('./fork/linkFinisher')).startForkLinkFinisher(),
    inertReason: 'First-send observers exist only while a pasted or uploaded fork is pending.',
  },
  researchPackReceiver: {
    id: 'research-pack-receiver',
    position: CleanupPositions.CleanupResearchPackReceiver,
    start: async () => (await import('./researchPack/receiver')).startResearchPackReceiver(),
    inertReason: 'Receives a research pack only on ChatGPT and Claude, never on Gemini.',
  },
  /** The Voyager panel's host side: it must exist with every plugin off, so it is no plugin. */
  panelShell: {
    id: 'panel-shell',
    position: CleanupPositions.CleanupPanelShell,
    start: startPanelShell,
  },
  /** Create mode works with every plugin off, like the panel that starts it. */
  createMode: {
    id: 'create-mode',
    position: CleanupPositions.CleanupCreateMode,
    start: async () => (await import('./createMode/index')).startCreateMode(),
  },
  /** Confirms each load to the crash guard; it must run with every plugin off, like the runtime. */
  scriptedPageGuard: {
    id: 'scripted-page-guard',
    position: CleanupPositions.CleanupScriptedPageGuard,
    start: async () => (await import('./scriptedGuard/index')).startScriptedPageGuard(),
  },
} as const satisfies Record<string, NativeFeature>;

export const NATIVE_FEATURE_LIST: readonly NativeFeature[] = Object.values(NATIVE_FEATURES);

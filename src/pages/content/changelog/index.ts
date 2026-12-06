import { StorageKeys } from '@/core/types/common';
import { releaseAnnouncement } from '@/core/utils/changelogNotifyMode';
import { EXTENSION_VERSION } from '@/core/utils/version';

import { unseenNoteVersions } from './noteSections';

/**
 * Lightweight list of versions that have release notes (one en.md per version),
 * so badge checks stay synchronous without importing the 510-note glob or modal.
 */
const NOTED_VERSIONS = Object.keys(
  import.meta.glob('./notes/*/en.md', { query: '?raw', import: 'default', eager: false }),
)
  .map((path) => path.split('/')[2] ?? '')
  .filter(Boolean);

const FORCE_POPUP_VERSIONS: ReadonlySet<string> = new Set(['1.4.5']);

export {
  resolveChangelogImageUrl,
  rewriteChangelogDocUrls,
  rewriteChangelogImageUrls,
} from './urlRewrite';

/**
 * Open the current release's changelog because the person asked for it (the
 * floating ball's NEW, the Prompt Manager's version badge). Always shows, no
 * read-gate countdown, and marks the release read even when it has no notes,
 * so a NEW mark never outlives the click.
 */
export async function openChangelog(options: { untilClosed?: boolean } = {}): Promise<boolean> {
  const { showChangelogModalRuntime } = await import('./runtime');
  const overlay = await showChangelogModalRuntime(EXTENSION_VERSION, false);
  if (!overlay) {
    try {
      await chrome.storage.local.set({
        [StorageKeys.CHANGELOG_DISMISSED_VERSION]: EXTENSION_VERSION,
      });
    } catch {
      // Ignore
    }
    return false;
  }
  if (!options.untilClosed) return true;
  return new Promise<boolean>((resolve) => {
    const observer = new MutationObserver(() => {
      if (!overlay.isConnected) {
        observer.disconnect();
        resolve(true);
      }
    });
    observer.observe(document.body, { childList: true });
  });
}

/** Whether the floating ball should carry NEW for the running release. */
export async function isChangelogBadgeDue(): Promise<boolean> {
  try {
    const stored = await chrome.storage.local.get([
      StorageKeys.CHANGELOG_NOTIFY_MODE,
      StorageKeys.CHANGELOG_DISMISSED_VERSION,
    ]);
    const readVersion = stored[StorageKeys.CHANGELOG_DISMISSED_VERSION] as string | undefined;
    // Fast-path: badge only ever fires when mode === 'badge' on an upgraded install.
    if (
      readVersion == null ||
      readVersion === EXTENSION_VERSION ||
      stored[StorageKeys.CHANGELOG_NOTIFY_MODE] !== 'badge'
    ) {
      return false;
    }
    const unread = unseenNoteVersions(NOTED_VERSIONS, readVersion, EXTENSION_VERSION);
    return (
      releaseAnnouncement({
        mode: stored[StorageKeys.CHANGELOG_NOTIFY_MODE],
        readVersion,
        currentVersion: EXTENSION_VERSION,
        forcePopup: FORCE_POPUP_VERSIONS.has(EXTENSION_VERSION),
        hasUnreadNotes: unread.length > 0,
      }) === 'badge'
    );
  } catch {
    return false;
  }
}

/**
 * Start the changelog feature.
 * Shows a version-based changelog popup when the user upgrades to a new version.
 * Returns a cleanup function.
 */
export async function startChangelog(opts: { onClosed?: () => void } = {}): Promise<() => void> {
  let overlayRef: HTMLDivElement | null = null;

  // Debug helper: switch DevTools console context to this extension's content script
  // (dropdown next to "top" in the console), then call:
  //   __gvChangelog()          — show current version
  //   __gvChangelog('1.2.8')   — show specific version
  (window as unknown as Record<string, unknown>).__gvChangelog = (version?: string) => {
    void import('./runtime').then(({ showChangelogModalRuntime }) =>
      showChangelogModalRuntime(version ?? EXTENSION_VERSION),
    );
  };

  try {
    const stored = await chrome.storage.local.get([
      StorageKeys.CHANGELOG_NOTIFY_MODE,
      StorageKeys.CHANGELOG_DISMISSED_VERSION,
    ]);
    const dismissed = stored[StorageKeys.CHANGELOG_DISMISSED_VERSION] as string | undefined;
    // Fast-path: user already saw this version -> never import the 510-note glob map or modal.
    if (dismissed === EXTENSION_VERSION) return () => {};
    // First install: record the running release as read without loading the changelog runtime.
    if (dismissed == null) {
      await chrome.storage.local.set({
        [StorageKeys.CHANGELOG_DISMISSED_VERSION]: EXTENSION_VERSION,
      });
      return () => {};
    }

    const { readAnnouncementRuntime, showChangelogModalRuntime, closeChangelogOverlayRuntime } =
      await import('./runtime');
    const { announcement } = await readAnnouncementRuntime(stored);
    if (announcement !== 'popup') return () => {};

    overlayRef = await showChangelogModalRuntime();
    if (overlayRef && opts.onClosed) {
      const node = overlayRef;
      const obs = new MutationObserver(() => {
        if (!node.isConnected) {
          obs.disconnect();
          try {
            opts.onClosed?.();
          } catch {
            /* non-critical */
          }
        }
      });
      obs.observe(document.body, { childList: true });
    }
    return () => {
      if (overlayRef) {
        closeChangelogOverlayRuntime(overlayRef);
        overlayRef = null;
      }
    };
  } catch {
    // Silently fail — changelog is non-critical
  }

  return () => {};
}

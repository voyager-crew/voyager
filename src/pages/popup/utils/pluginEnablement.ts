import browser, { type Manifest, type Permissions } from 'webextension-polyfill';

import { markSiteIncluded } from '@/core/services/CloudSyncScope';
import { logger } from '@/core/services/LoggerService';
import {
  browserSupportsDynamicContentScriptRegistration,
  getVoyagerBuildTarget,
  isFirefox,
  supportsDynamicContentScriptRegistration,
} from '@/core/utils/browser';
import { CHATGPT_RESPONSE_NOTIFICATION_PLUGIN_ID } from '@/features/plugins/builtin/chatgptResponseNotification/manifest';
import { isLocalPluginId } from '@/features/plugins/local/localPluginId';
import { enableLocalPluginIfUnchanged } from '@/features/plugins/local/localPluginStore';
import { PLUGIN_CONTENT_SCRIPT_SYNC_MESSAGE } from '@/features/plugins/runtime/messages';
import {
  partitionPluginOriginPatterns,
  pluginToOriginPatternsForActiveUrl,
} from '@/features/plugins/runtime/siteRegistration';
import { catalogSiteForUrl } from '@/features/plugins/sites/siteAccessSites';
import {
  legacyBindingFor,
  legacyEnableWrite,
} from '@/features/plugins/storage/legacySettingBindings';
import { setPluginEnabled } from '@/features/plugins/storage/pluginState';
import { promptCoverageBindingFor } from '@/features/plugins/storage/promptCoverageBinding';
import type { PluginManifest } from '@/features/plugins/types';

import { writePopupSyncStorageChecked } from './popupStorage';

/**
 * Ask the background service to reconcile dynamic plugin content scripts after
 * an optional host permission grant. This is best-effort because Chrome may
 * close the popup while displaying its permission prompt; the background
 * permissions listener remains the fallback in that case. Returns whether the
 * background confirmed that reconciliation completed.
 */
export async function requestPluginContentScriptSync(): Promise<boolean> {
  try {
    const response = (await browser.runtime.sendMessage({
      type: PLUGIN_CONTENT_SCRIPT_SYNC_MESSAGE,
    })) as { ok?: unknown } | null;
    return response?.ok === true;
  } catch {
    // Chrome may close the popup while showing the optional-host prompt. The
    // background permissions.onAdded listener remains the fallback in that case.
    return false;
  }
}

/**
 * Whether the page's own grant was held before the click; a grant that comes
 * new may put the site back in sync. Unknown counts as held, so an opt-out stays.
 */
function startPageHeldLookup(origins: readonly string[]): Promise<boolean> {
  const { topFrameOrigins } = partitionPluginOriginPatterns(origins);
  if (!topFrameOrigins.length) return Promise.resolve(true);
  try {
    const lookup = browser.permissions?.contains?.({
      origins: topFrameOrigins,
    });
    return Promise.resolve(lookup ?? true).then(
      (held) => held !== false,
      () => true,
    );
  } catch {
    return Promise.resolve(true);
  }
}

/** Whether all of `access` is held; an unanswerable lookup counts as not. */
async function holdsAccess(access: Permissions.Permissions): Promise<boolean> {
  try {
    return (await browser.permissions.contains(access)) === true;
  } catch {
    return false;
  }
}

/**
 * A site the person just granted access to joins cloud sync, even one turned
 * off there before, as when the panel turns it on. The background does the
 * same on `permissions.onAdded`, which covers a popup closed by the prompt;
 * this covers Edge, which may not deliver that event. Best-effort and
 * idempotent: the grant stands whether or not the sync row could be written.
 */
function includeGrantedSite(activeUrl: string | undefined): void {
  const site = activeUrl ? catalogSiteForUrl(activeUrl) : undefined;
  if (!site) return;
  void markSiteIncluded(site.id).catch((error: unknown) =>
    logger.warn('Could not include the site in sync', { site: site.id, error: String(error) }),
  );
}

/**
 * Whether this browser can grant and inject the optional host access plugins
 * need at all, wherever the asking frame is (not Firefox < 128 or Safari < 16.4).
 * Firefox's in-page panel frame has neither `permissions` nor `scripting` on a
 * browser that supports both, so there a frame without `permissions` says
 * nothing about the browser. Elsewhere it means no support: a Safari exposing
 * a reduced UA is then decided by this frame's `scripting`, as before.
 */
export function browserGrantsPluginSiteAccess(): boolean {
  if (!browserSupportsDynamicContentScriptRegistration()) return false;
  if (!browser.permissions?.request) return isFirefox();
  return supportsDynamicContentScriptRegistration();
}

/**
 * Firefox and Safari accept `permissions.request` only while the click's user
 * gesture lasts, which the first await ends: Safari otherwise rejects with
 * "Must be called during a user gesture" and the switch reads as denied.
 */
export function requestMustBeFirstAwait(): boolean {
  return isFirefox() || getVoyagerBuildTarget() === 'safari';
}

/** Whether this frame can ask for that access itself: the popup can, Firefox's in-page panel cannot. */
export function canGrantPluginSiteAccess(): boolean {
  return !!browser.permissions?.request && browserGrantsPluginSiteAccess();
}

/**
 * Whether the plugin already holds the optional host access it needs on the
 * active site. An enabled plugin can still lack it: Chrome closes the popup
 * while its permission prompt is open, after the enable was persisted. Unknown
 * answers count as granted so a check failure never hides a working plugin.
 */
export async function hasPluginSiteAccess(
  plugin: PluginManifest,
  activeUrl: string | undefined,
): Promise<boolean> {
  const origins = pluginToOriginPatternsForActiveUrl(plugin, activeUrl);
  if (!origins.length || !browser.permissions?.contains) return true;
  try {
    return await browser.permissions.contains({ origins });
  } catch {
    return true;
  }
}

/**
 * A later switch on a site reuses the grant an earlier one made: when only a
 * companion frame's origin is missing (Claude's artifacts), the plugin turns on
 * without a prompt and its row offers the repair, as after a plugin update.
 */
async function reusesSiteGrant(
  origins: readonly string[],
  permissions: readonly Manifest.OptionalPermission[],
): Promise<boolean> {
  const { topFrameOrigins, embeddedFrameOrigins } = partitionPluginOriginPatterns(origins);
  if (permissions.length > 0 || embeddedFrameOrigins.length === 0 || !topFrameOrigins.length) {
    return false;
  }
  try {
    return await browser.permissions.contains({ origins: topFrameOrigins });
  } catch {
    return false;
  }
}

/** What the caller already knows about the site's grant, for a browser that cannot ask first. */
export interface SiteGrantHint {
  /** The plugin's page origin was granted when last looked up. */
  readonly pageGranted?: boolean;
  /**
   * The caller is a frame inside the active page (the in-page panel on its own
   * page), so Voyager runs there and the page's own origin is granted.
   */
  readonly onActivePage?: boolean;
  /** The caller hands an `elsewhere` outcome to the popup; without it that is `unsupported`. */
  readonly handsOff?: boolean;
  /**
   * Something was awaited since the click (the panel's import), so Firefox and Safari
   * would refuse a request: access already held turns the plugin on, and missing
   * access is `elsewhere` (with `handsOff`) or `denied`, for a later click to ask.
   */
  readonly gestureSpent?: boolean;
}

/**
 * Whether a frame that cannot ask (Firefox's in-page panel) already has all the
 * access the plugin needs: only the page's own origin, which Voyager running on
 * the page proves is granted. A companion frame's origin or an API permission
 * still has to be asked for elsewhere.
 */
function heldByActivePage(
  origins: readonly string[],
  permissions: readonly Manifest.OptionalPermission[],
  activeUrl: string | undefined,
  hint: SiteGrantHint | undefined,
): boolean {
  if (hint?.onActivePage !== true || permissions.length > 0 || !activeUrl) return false;
  let own: string;
  try {
    const { protocol, hostname } = new URL(activeUrl);
    own = `${protocol}//${hostname}/*`;
  } catch {
    return false;
  }
  return origins.every((origin) => origin === own);
}

/**
 * Firefox's form of the same reuse. Its prompt must be the gesture's first
 * await, so the grant is the one looked up before the click: with the page
 * origin held, a missing companion is left to the row's repair.
 */
function reusesKnownSiteGrant(
  origins: readonly string[],
  permissions: readonly Manifest.OptionalPermission[],
  hint: SiteGrantHint | undefined,
): boolean {
  if (hint?.pageGranted !== true || permissions.length > 0) return false;
  return partitionPluginOriginPatterns(origins).embeddedFrameOrigins.length > 0;
}

/** Safari asks a page-and-companion-frame plugin for the page alone, never the frame first. */
function asksSafariForPageOnly(
  origins: readonly string[],
  permissions: readonly Manifest.OptionalPermission[],
): boolean {
  if (getVoyagerBuildTarget() !== 'safari' || permissions.length > 0) return false;
  const { topFrameOrigins, embeddedFrameOrigins } = partitionPluginOriginPatterns(origins);
  return topFrameOrigins.length > 0 && embeddedFrameOrigins.length > 0;
}

/**
 * Optional API permissions a builtin plugin needs beyond host access, asked in
 * the same gesture: Firefox allows one prompt as the gesture's first await.
 * Safari delivers notifications through its native app, not this permission.
 */
function pluginApiPermissions(plugin: PluginManifest): Manifest.OptionalPermission[] {
  return plugin.id === CHATGPT_RESPONSE_NOTIFICATION_PLUGIN_ID &&
    getVoyagerBuildTarget() !== 'safari'
    ? ['notifications']
    : [];
}

/**
 * `enabled` / `disabled`: the requested state was saved. `denied`: the user
 * refused (or the browser failed) the host-access prompt. `unsupported`: this
 * browser cannot grant or inject the access the plugin needs on this site.
 * `elsewhere`: the browser can, but not from this frame (Firefox's in-page
 * panel), and the plugin needs access the page does not prove it holds; only
 * a caller that `handsOff` gets it, and hands the grant to the popup. Nothing
 * was saved.
 * `changed`: a local plugin's content changed (re-imported elsewhere) after the
 * user saw it, so it stays off until they review the new content.
 * `write_failed`: the new state could not be stored (a local plugin's enable, or
 * a legacy-bound official plugin's sync key); the previous state stays.
 */
export type PluginToggleOutcome =
  | 'enabled'
  | 'disabled'
  | 'denied'
  | 'unsupported'
  | 'elsewhere'
  | 'changed'
  | 'write_failed';

/**
 * Store an enable flag where the plugin reads it: a legacy-bound official
 * plugin ignores its `gvPluginsState` entry, so its switch is the old sync key.
 */
async function writeEnabled(plugin: PluginManifest, enabled: boolean): Promise<boolean> {
  if (legacyBindingFor(plugin.id)) {
    return writePopupSyncStorageChecked(legacyEnableWrite(plugin.id, enabled));
  }
  await setPluginEnabled(plugin.id, enabled);
  return true;
}

/**
 * Persist the enable state. A local plugin is switched on only while its
 * stored content is still the manifest the user saw; otherwise this returns
 * why it stayed off.
 */
async function persistEnabled(
  plugin: PluginManifest,
  enabled: boolean,
): Promise<'saved' | 'changed' | 'write_failed'> {
  if (enabled && isLocalPluginId(plugin.id)) {
    const result = await enableLocalPluginIfUnchanged(plugin);
    return result === 'enabled' ? 'saved' : result;
  }
  return (await writeEnabled(plugin, enabled)) ? 'saved' : 'write_failed';
}

/**
 * Turn a plugin on or off from a popup gesture, requesting the optional host
 * access it needs on the active site first. `onEnabledChange` mirrors every
 * persisted state change into the caller's UI as it happens, including the
 * optimistic enable written before Chrome's permission prompt.
 */
export async function setPluginEnabledWithSiteAccess(
  plugin: PluginManifest,
  next: boolean,
  activeUrl: string | undefined,
  onEnabledChange: (enabled: boolean) => void,
  hint?: SiteGrantHint,
): Promise<PluginToggleOutcome> {
  // Prompt Manager's catalog switch is the page host's coverage entry, which the
  // popup writes in one place only (useCustomWebsites, through usePromptSwitch).
  if (promptCoverageBindingFor(plugin.id)) return 'write_failed';
  if (next) {
    const origins = pluginToOriginPatternsForActiveUrl(plugin, activeUrl);
    const permissions = pluginApiPermissions(plugin);
    const access = permissions.length > 0 ? { origins, permissions } : { origins };
    if (origins.length > 0 || permissions.length > 0) {
      // This plugin needs host access on a site Voyager reaches only via dynamic
      // content-script registration. If the platform can't grant or inject that
      // (an old Safari/build without the required APIs, or Firefox < 128 which
      // ignores optional_host_permissions), enabling would be a silent no-op —
      // so refuse and explain, instead of a misleading toggle.
      if (origins.length > 0 && !browserGrantsPluginSiteAccess()) return 'unsupported';
      // Firefox gives its in-page panel frame no `permissions` API (#1118): a
      // switch there needs no prompt when the page's own origin is all it needs,
      // and otherwise goes to the popup, which can ask.
      if (!browser.permissions?.request) {
        if (!heldByActivePage(origins, permissions, activeUrl, hint))
          return hint?.handsOff ? 'elsewhere' : 'unsupported';
      } else if (hint?.gestureSpent && requestMustBeFirstAwait()) {
        // A held page grant is enough; a missing companion frame is left to the row's repair.
        if (!(await holdsAccess(access)) && !(await reusesSiteGrant(origins, permissions)))
          return hint.handsOff ? 'elsewhere' : 'denied';
      } else {
        // Set once the switch is saved before the prompt, so only that write is undone on failure.
        let savedBeforeAsking = false;
        try {
          // Firefox and Safari require permissions.request to be the first await
          // in the user gesture, so skip the contains() pre-check there.
          if (!requestMustBeFirstAwait() && browser.permissions.contains) {
            const alreadyGranted = await browser.permissions.contains(access);
            if (!alreadyGranted && !(await reusesSiteGrant(origins, permissions))) {
              const pageHeld = await startPageHeldLookup(origins);
              // Chrome closes extension popups while showing an optional-host
              // prompt. Persist the user's intent BEFORE opening it so a
              // successful grant can be completed by the background even if
              // the popup is closed before permissions.request resolves.
              onEnabledChange(true);
              savedBeforeAsking = true;
              const persisted = await persistEnabled(plugin, true);
              if (persisted !== 'saved') {
                onEnabledChange(false);
                return persisted;
              }
              const granted = await browser.permissions.request(access);
              if (!granted) {
                onEnabledChange(false);
                await writeEnabled(plugin, false);
                return 'denied';
              }
              if (!pageHeld) includeGrantedSite(activeUrl);
              // Edge can resolve the request without reliably delivering the
              // permissions.onAdded event that normally performs registration.
              // Reconcile explicitly while retaining onAdded as Chrome's
              // popup-close fallback.
              await requestPluginContentScriptSync();
              return 'enabled';
            }
          } else if (
            !reusesKnownSiteGrant(origins, permissions, hint) &&
            !asksSafariForPageOnly(origins, permissions)
          ) {
            // Looked up without awaiting, so the request stays the click's first await. These
            // browsers answer a grant they already hold with true.
            const heldBefore = startPageHeldLookup(origins);
            if (!(await browser.permissions.request(access))) return 'denied';
            if (!(await heldBefore)) includeGrantedSite(activeUrl);
          } else if (getVoyagerBuildTarget() === 'safari') {
            // Safari asks for the page alone, held or not (a lookup may not have answered yet),
            // and answers a grant it holds without a prompt; the companion frame is left to the
            // row's repair once the lookups settle.
            const { topFrameOrigins } = partitionPluginOriginPatterns(origins);
            const heldBefore = startPageHeldLookup(origins);
            if (!(await browser.permissions.request({ origins: topFrameOrigins }))) return 'denied';
            if (!(await heldBefore)) includeGrantedSite(activeUrl);
          }
        } catch {
          // A request that fails before anything was saved leaves the stored switch as it was.
          if (savedBeforeAsking) {
            onEnabledChange(false);
            await writeEnabled(plugin, false);
          }
          return 'denied';
        }
      }
    }
  }
  onEnabledChange(next);
  const persisted = await persistEnabled(plugin, next);
  if (persisted !== 'saved') {
    onEnabledChange(!next);
    return persisted;
  }
  return next ? 'enabled' : 'disabled';
}

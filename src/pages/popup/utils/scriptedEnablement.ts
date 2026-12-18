import browser from 'webextension-polyfill';

import { pluginToOriginPatternsForActiveUrl } from '@/features/plugins/runtime/siteRegistration';
import {
  disableScripted,
  enableScriptedIfUnchanged,
  scriptedReviewHash,
} from '@/features/plugins/scripted/state';
import type { ScriptedManifest } from '@/features/plugins/scripted/types';

import { requestMustBeFirstAwait } from './pluginEnablement';

export type ScriptedTurnOnResult = 'enabled' | 'changed' | 'denied' | 'write_failed';

/**
 * Turn on the scripted creation the user is looking at, from their click.
 * The enable binds to the hash of `reviewed`, the manifest on screen, so a
 * re-import since then is `changed` and nothing turns on. User scripts inject
 * only where Voyager holds host access, so a site Voyager reaches through
 * optional access is asked for in the same click; refusing it turns the
 * creation off again. The enable is written first because Chrome may close
 * the popup while its prompt is open; the background reconciles on the grant.
 */
export async function enableScriptedWithSiteAccess(
  reviewed: ScriptedManifest,
  activeUrl: string | undefined,
  { gestureSpent = false }: { readonly gestureSpent?: boolean } = {},
): Promise<ScriptedTurnOnResult> {
  const origins = pluginToOriginPatternsForActiveUrl(reviewed, activeUrl);
  // Firefox and Safari grant only while the click's gesture lasts, so they ask
  // before anything else is awaited; a refusal then writes nothing. Once the
  // gesture is spent (after the panel's import) they only use access already
  // held, and leave asking to a later click.
  if (origins.length > 0 && requestMustBeFirstAwait()) {
    let granted = false;
    try {
      granted = gestureSpent
        ? await browser.permissions.contains({ origins })
        : await browser.permissions.request({ origins });
    } catch {
      // Refused, or asked outside the gesture.
    }
    if (!granted) return 'denied';
    return await enableScriptedIfUnchanged(reviewed.id, await scriptedReviewHash(reviewed));
  }
  const enabled = await enableScriptedIfUnchanged(reviewed.id, await scriptedReviewHash(reviewed));
  if (enabled !== 'enabled') return enabled;
  if (origins.length === 0) return 'enabled';
  try {
    if (await browser.permissions.contains({ origins })) return 'enabled';
    if (await browser.permissions.request({ origins })) return 'enabled';
  } catch {
    // A refused or failed prompt leaves it off below.
  }
  await disableScripted(reviewed.id);
  return 'denied';
}

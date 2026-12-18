import { useCallback, useEffect, useState } from 'react';

import browser from 'webextension-polyfill';

import { getVoyagerBuildTarget } from '@/core/utils/browser';
import {
  partitionPluginOriginPatterns,
  pluginToOriginPatternsForActiveUrl,
} from '@/features/plugins/runtime/siteRegistration';
import type { PluginManifest } from '@/features/plugins/types';

import {
  browserGrantsPluginSiteAccess,
  canGrantPluginSiteAccess,
  requestMustBeFirstAwait,
  requestPluginContentScriptSync,
  setPluginEnabledWithSiteAccess,
} from '../utils/pluginEnablement';
import type { EnabledMap } from './usePluginPreferences';

/** Where the switches live, for a frame that cannot ask for access itself (Firefox's in-page panel). */
export interface PluginAccessFrame {
  /** The frame sits inside the active page, so the page's own origin is granted. */
  readonly onActivePage?: boolean;
  /** Hands the plugin's grant, which this frame cannot ask for, to the popup; reports a failed handoff itself. */
  readonly askElsewhere?: (plugin: PluginManifest) => void;
}

export function usePluginAccess(
  manifests: readonly PluginManifest[],
  activeUrl: string | undefined,
  enabledMap: EnabledMap,
  onEnabledChange: (id: string, enabled: boolean) => void,
  frame: PluginAccessFrame = {},
) {
  const { onActivePage, askElsewhere } = frame;
  const [deniedId, setDeniedId] = useState<string | null>(null);
  const [unsupportedId, setUnsupportedId] = useState<string | null>(null);
  // Why a local plugin's enable was refused: re-imported meanwhile, or not stored.
  const [enableRefusal, setEnableRefusal] = useState<{
    id: string;
    key: 'localPluginChangedBeforeEnable' | 'settingsUpdateFailed';
  } | null>(null);
  const [missingPermissionIds, setMissingPermissionIds] = useState<Set<string>>(new Set());
  // A site revoked from the site access card, or granted elsewhere, rechecks the rows below.
  const [permissionChanges, setPermissionChanges] = useState(0);
  // Page grants looked up before a click (below). Safari forgets them at once when access may
  // have changed, as its click asks again; Firefox keeps them until looked up again.
  const [pageGrantedIds, setPageGrantedIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const permissions = browser.permissions;
    const forgets = getVoyagerBuildTarget() === 'safari';
    const recheck = () => {
      if (forgets) setPageGrantedIds(new Set());
      setPermissionChanges((count) => count + 1);
    };
    permissions?.onAdded?.addListener(recheck);
    permissions?.onRemoved?.addListener(recheck);
    if (forgets) window.addEventListener('focus', recheck);
    return () => {
      permissions?.onAdded?.removeListener(recheck);
      permissions?.onRemoved?.removeListener(recheck);
      window.removeEventListener('focus', recheck);
    };
  }, []);
  // Plugin updates can add a narrowly-scoped companion origin after a user has
  // already enabled the plugin. Chrome cannot grant that new optional origin in
  // the background, so surface an explicit user-gesture repair instead of
  // silently leaving the new surface inactive.
  useEffect(() => {
    let active = true;
    if (!browser.permissions?.contains) return;

    const enabledPlugins = manifests.filter((plugin) => enabledMap[plugin.id] === true);
    void Promise.all(
      enabledPlugins.map(async (plugin): Promise<string | null> => {
        const origins = pluginToOriginPatternsForActiveUrl(plugin, activeUrl);
        if (!origins.length) return null;
        try {
          return (await browser.permissions.contains({ origins })) ? null : plugin.id;
        } catch {
          return null;
        }
      }),
    ).then((missingIds) => {
      if (active) setMissingPermissionIds(new Set(missingIds.filter((id): id is string => !!id)));
    });

    return () => {
      active = false;
    };
  }, [activeUrl, enabledMap, manifests, permissionChanges]);

  // Firefox and Safari show a prompt only as the gesture's first await, so the site
  // grant a later switch reuses is looked up beforehand: plugins whose page
  // origin is held while a companion frame's may still be missing.
  useEffect(() => {
    let active = true;
    if (!requestMustBeFirstAwait() || !browser.permissions?.contains) return;
    void Promise.all(
      manifests.map(async (plugin): Promise<string | null> => {
        const { topFrameOrigins, embeddedFrameOrigins } = partitionPluginOriginPatterns(
          pluginToOriginPatternsForActiveUrl(plugin, activeUrl),
        );
        if (!topFrameOrigins.length || !embeddedFrameOrigins.length) return null;
        try {
          return (await browser.permissions.contains({ origins: topFrameOrigins }))
            ? plugin.id
            : null;
        } catch {
          return null;
        }
      }),
    ).then((ids) => {
      if (active) setPageGrantedIds(new Set(ids.filter((id): id is string => !!id)));
    });
    return () => {
      active = false;
    };
  }, [activeUrl, manifests, permissionChanges]);

  const handleToggle = useCallback(
    async (plugin: PluginManifest, next: boolean) => {
      setDeniedId(null);
      setUnsupportedId(null);
      setEnableRefusal(null);
      const outcome = await setPluginEnabledWithSiteAccess(
        plugin,
        next,
        activeUrl,
        (enabled) => onEnabledChange(plugin.id, enabled),
        { pageGranted: pageGrantedIds.has(plugin.id), onActivePage, handsOff: !!askElsewhere },
      );
      if (outcome === 'denied') setDeniedId(plugin.id);
      else if (outcome === 'unsupported') setUnsupportedId(plugin.id);
      else if (outcome === 'elsewhere') {
        if (askElsewhere) askElsewhere(plugin);
        else setUnsupportedId(plugin.id);
      } else if (outcome === 'changed')
        setEnableRefusal({ id: plugin.id, key: 'localPluginChangedBeforeEnable' });
      // The generic "Couldn't update the setting. Try again." message.
      else if (outcome === 'write_failed')
        setEnableRefusal({ id: plugin.id, key: 'settingsUpdateFailed' });
    },
    [activeUrl, askElsewhere, onActivePage, onEnabledChange, pageGrantedIds],
  );

  const handleGrantRequiredAccess = useCallback(
    async (plugin: PluginManifest) => {
      setDeniedId(null);
      setUnsupportedId(null);
      const origins = pluginToOriginPatternsForActiveUrl(plugin, activeUrl);
      if (!origins.length) {
        setMissingPermissionIds((previous) => {
          const next = new Set(previous);
          next.delete(plugin.id);
          return next;
        });
        return;
      }
      if (!browserGrantsPluginSiteAccess()) {
        setUnsupportedId(plugin.id);
        return;
      }
      if (!canGrantPluginSiteAccess()) {
        if (askElsewhere) askElsewhere(plugin);
        else setUnsupportedId(plugin.id);
        return;
      }
      try {
        if (!(await browser.permissions.request({ origins }))) {
          setDeniedId(plugin.id);
          return;
        }
        if (!(await requestPluginContentScriptSync())) return;
        setMissingPermissionIds((previous) => {
          const next = new Set(previous);
          next.delete(plugin.id);
          return next;
        });
      } catch {
        setDeniedId(plugin.id);
      }
    },
    [activeUrl, askElsewhere],
  );

  return {
    deniedId,
    unsupportedId,
    enableRefusal,
    missingPermissionIds,
    handleToggle,
    handleGrantRequiredAccess,
  };
}

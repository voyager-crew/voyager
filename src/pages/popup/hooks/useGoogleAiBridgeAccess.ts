import { useCallback, useEffect, useState } from 'react';

import browser from 'webextension-polyfill';

import { isFirefox } from '@/core/utils/browser';
import type { BridgeSite } from '@/features/bridge/protocol';
import { CHATGPT_LOCAL_BRIDGE_PLUGIN_ID } from '@/features/plugins/builtin/chatgptLocalBridge/manifest';
import {
  FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
  GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
  NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
} from '@/features/plugins/builtin/googleAiLocalBridge/manifests';
import { isPluginEnabled } from '@/features/plugins/storage/pluginDefaults';
import {
  loadPluginState,
  setPluginEnabled,
  subscribePluginState,
} from '@/features/plugins/storage/pluginState';
import type { TranslationKey } from '@/utils/translations';

import {
  browserGrantsPluginSiteAccess,
  requestPluginContentScriptSync,
} from '../utils/pluginEnablement';

export type GoogleAiBridgeSite = Exclude<BridgeSite, 'chatgpt'>;

export interface GoogleAiBridgeSiteEntry {
  readonly site: GoogleAiBridgeSite;
  readonly pluginId: string;
  readonly labelKey: TranslationKey;
  readonly hostLabel: string;
  readonly hostPatterns: readonly string[];
  readonly staticallyGranted: boolean;
}

export const GOOGLE_AI_BRIDGE_SITES: readonly GoogleAiBridgeSiteEntry[] = [
  {
    site: 'gemini',
    pluginId: GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
    labelKey: 'bridgeSiteGemini',
    hostLabel: 'gemini.google.com',
    hostPatterns: ['https://gemini.google.com/*'],
    staticallyGranted: true,
  },
  {
    site: 'flow',
    pluginId: FLOW_LOCAL_BRIDGE_PLUGIN_ID,
    labelKey: 'bridgeSiteFlow',
    hostLabel: 'flow.google.com',
    hostPatterns: ['https://flow.google.com/*'],
    staticallyGranted: false,
  },
  {
    site: 'flowmusic',
    pluginId: FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
    labelKey: 'bridgeSiteFlowMusic',
    hostLabel: 'flowmusic.app',
    hostPatterns: ['https://www.flowmusic.app/*', 'https://flowmusic.app/*'],
    staticallyGranted: false,
  },
  {
    site: 'notebooklm',
    pluginId: NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
    labelKey: 'bridgeSiteNotebookLm',
    hostLabel: 'notebook.google.com',
    hostPatterns: ['https://notebook.google.com/*', 'https://notebooklm.google.com/*'],
    staticallyGranted: false,
  },
];

export const BRIDGE_PLUGIN_IDS: readonly string[] = [
  CHATGPT_LOCAL_BRIDGE_PLUGIN_ID,
  ...GOOGLE_AI_BRIDGE_SITES.map((entry) => entry.pluginId),
];

async function hasAnyOrigin(patterns: readonly string[]): Promise<boolean> {
  const contains = browser.permissions?.contains;
  if (typeof contains !== 'function') return true;
  const checks = await Promise.all(
    patterns.map((pattern) => contains({ origins: [pattern] }).catch(() => false)),
  );
  return checks.some(Boolean);
}

/** State + permission controls for the 4 Google AI bridge plugins. */
export function useGoogleAiBridgeAccess() {
  const [enabledBySite, setEnabledBySite] = useState<Record<GoogleAiBridgeSite, boolean>>({
    gemini: false,
    flow: false,
    flowmusic: false,
    notebooklm: false,
  });
  const [permissionBySite, setPermissionBySite] = useState<Record<GoogleAiBridgeSite, boolean>>({
    gemini: true,
    flow: false,
    flowmusic: false,
    notebooklm: false,
  });
  const [errorKey, setErrorKey] = useState<TranslationKey | null>(null);

  const refreshPermissions = useCallback(async () => {
    const entries = await Promise.all(
      GOOGLE_AI_BRIDGE_SITES.map(async (site) => [
        site.site,
        site.staticallyGranted ? true : await hasAnyOrigin(site.hostPatterns),
      ]),
    );
    setPermissionBySite(Object.fromEntries(entries) as Record<GoogleAiBridgeSite, boolean>);
  }, []);

  useEffect(() => {
    let active = true;
    const applyState = (state: Record<string, { enabled?: boolean }>) => {
      setEnabledBySite({
        gemini: isPluginEnabled(state, GEMINI_LOCAL_BRIDGE_PLUGIN_ID),
        flow: isPluginEnabled(state, FLOW_LOCAL_BRIDGE_PLUGIN_ID),
        flowmusic: isPluginEnabled(state, FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID),
        notebooklm: isPluginEnabled(state, NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID),
      });
    };
    void loadPluginState().then((state) => {
      if (active) applyState(state);
    });
    const unsubscribe = subscribePluginState((state) => {
      if (active) applyState(state);
    });
    void refreshPermissions();
    const recheck = () => void refreshPermissions();
    browser.permissions?.onAdded?.addListener(recheck);
    browser.permissions?.onRemoved?.addListener(recheck);
    return () => {
      active = false;
      unsubscribe();
      browser.permissions?.onAdded?.removeListener(recheck);
      browser.permissions?.onRemoved?.removeListener(recheck);
    };
  }, [refreshPermissions]);

  const toggleSite = useCallback(
    async (entry: GoogleAiBridgeSiteEntry, next: boolean): Promise<void> => {
      setErrorKey(null);
      if (next && !entry.staticallyGranted) {
        const request = browser.permissions?.request;
        if (!browserGrantsPluginSiteAccess() || typeof request !== 'function') {
          setErrorKey('pluginUnsupportedPlatform');
          return;
        }
        try {
          if (!isFirefox() && typeof browser.permissions?.contains === 'function') {
            const has = await hasAnyOrigin(entry.hostPatterns);
            if (!has) {
              setEnabledBySite((prev) => ({ ...prev, [entry.site]: true }));
              await setPluginEnabled(entry.pluginId, true);
              const granted = await request({ origins: [...entry.hostPatterns] });
              if (!granted) {
                setEnabledBySite((prev) => ({ ...prev, [entry.site]: false }));
                await setPluginEnabled(entry.pluginId, false);
                setErrorKey('pluginPermissionDenied');
                return;
              }
              await requestPluginContentScriptSync();
              await refreshPermissions();
              return;
            }
          } else {
            const granted = await request({ origins: [...entry.hostPatterns] });
            if (!granted) {
              setErrorKey('pluginPermissionDenied');
              return;
            }
            setEnabledBySite((prev) => ({ ...prev, [entry.site]: true }));
            await setPluginEnabled(entry.pluginId, true);
            await requestPluginContentScriptSync();
            await refreshPermissions();
            return;
          }
        } catch {
          setEnabledBySite((prev) => ({ ...prev, [entry.site]: false }));
          await setPluginEnabled(entry.pluginId, false);
          setErrorKey('pluginPermissionDenied');
          return;
        }
      }
      setEnabledBySite((prev) => ({ ...prev, [entry.site]: next }));
      await setPluginEnabled(entry.pluginId, next);
      await requestPluginContentScriptSync();
    },
    [refreshPermissions],
  );

  const grantAccess = useCallback(
    async (entry: GoogleAiBridgeSiteEntry): Promise<void> => {
      setErrorKey(null);
      const request = browser.permissions?.request;
      if (!browserGrantsPluginSiteAccess() || typeof request !== 'function') {
        setErrorKey('pluginUnsupportedPlatform');
        return;
      }
      try {
        const granted = await request({ origins: [...entry.hostPatterns] });
        if (!granted) {
          setErrorKey('pluginPermissionDenied');
          return;
        }
        await requestPluginContentScriptSync();
        await refreshPermissions();
      } catch {
        setErrorKey('pluginPermissionDenied');
      }
    },
    [refreshPermissions],
  );

  return { enabledBySite, permissionBySite, errorKey, toggleSite, grantAccess };
}

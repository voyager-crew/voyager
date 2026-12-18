import { useCallback, useEffect, useMemo, useState } from 'react';

import browser from 'webextension-polyfill';

import { getVoyagerBuildTarget } from '@/core/utils/browser';
import type { PanelGrantTarget } from '@/features/panel/protocol';
import { OFFICIAL_PLUGIN_IDS } from '@/features/plugins/sites/featureOwners';
import { matchesAnyPattern } from '@/features/plugins/sites/matchPattern';
import {
  type AccessSite,
  CATALOG_SITES,
  otherWebsiteEntries,
  otherWebsiteForUrl,
  siteCoverageOn,
} from '@/features/plugins/sites/siteAccessSites';
import { effectivePluginView } from '@/features/plugins/storage/effectivePluginView';
import {
  promptCoverageBindingFor,
  promptCoverageBindingForUrl,
} from '@/features/plugins/storage/promptCoverageBinding';
import type { PluginManifest } from '@/features/plugins/types';
import type { TranslationKey } from '@/utils/translations';

import { displayName, pickLocalized } from '../components/PluginIdentity';
import { holdsAny, holdsOrigin, pageOrigin } from '../utils/sitePermissions';
import type { useCustomWebsites } from './useCustomWebsites';
import type { usePopupPlugins } from './usePopupPlugins';
import { usePromptSwitch } from './usePromptSwitch';
import { useSiteAccessActions } from './useSiteAccessActions';
import type { UndoOffer, WithdrawUndoOffer } from './useUndoToast';

type Coverage = Pick<
  ReturnType<typeof useCustomWebsites>,
  | 'customWebsites'
  | 'setPromptCoverage'
  | 'removeEntries'
  | 'restoreEntries'
  | 'restoreAccess'
  | 'handleRemoveWebsite'
>;

/** `unknown` until the browser has answered, so no site flashes as not allowed. */
export type SiteAccessState = 'unknown' | 'granted' | 'none';

export interface CatalogSiteRow {
  readonly site: AccessSite;
  readonly access: SiteAccessState;
  /** The features that are on there, by name, Prompt Manager first. */
  readonly features: readonly string[];
}

export interface SiteAccessOptions {
  readonly activeUrl: string;
  readonly coverage: Coverage;
  /** The complete catalog and its stored state, so a site's features are listed from any tab. */
  readonly plugins: Pick<
    ReturnType<typeof usePopupPlugins>,
    'pluginManifests' | 'pluginState' | 'legacySettings'
  >;
  readonly language: string;
  readonly t: (key: TranslationKey) => string;
  readonly onUndoOffer: (offer: UndoOffer) => WithdrawUndoOffer;
  /**
   * The caller is a frame inside the active page (the in-page panel on its own
   * page), so the page's origin is granted even where this frame cannot ask
   * the browser (Firefox gives the panel no `permissions` API).
   */
  readonly onActivePage?: boolean;
  /** A feature's grant the panel handed over (`usePopupOpenCard`), offered on the card. */
  readonly handoff?: PanelGrantTarget | null;
}

const OFFICIAL_IDS: ReadonlySet<string> = new Set(Object.values(OFFICIAL_PLUGIN_IDS));

const isPromptPlugin = (plugin: PluginManifest) => promptCoverageBindingFor(plugin.id) !== null;

/**
 * The site access card's state: which supported sites Voyager can reach, the
 * features on there, revoking a site with an undo, and Prompt Manager's switch
 * on the open site, which reuses a site's existing grant instead of asking again.
 */
export function useSiteAccess({
  activeUrl,
  coverage,
  plugins,
  language,
  t,
  onUndoOffer,
  onActivePage = false,
  handoff = null,
}: SiteAccessOptions) {
  const [granted, setGranted] = useState<ReadonlySet<string> | null>(null);
  const [pageGranted, setPageGranted] = useState<boolean | null>(null);
  const [checks, setChecks] = useState(0);
  const recheck = useCallback(() => setChecks((count) => count + 1), []);

  // A grant made from a plugin row, or a site removed in the browser, shows here at once.
  // Safari forgets the page grant a click reuses until it is looked up again, also when the
  // popup comes back into focus; its click asks for it again anyway (usePromptSwitch).
  // Firefox cannot ask after the click, so it keeps the last answer until the new one.
  useEffect(() => {
    const permissions = browser.permissions;
    const forgets = getVoyagerBuildTarget() === 'safari';
    const changed = () => {
      if (forgets) setPageGranted(null);
      recheck();
    };
    permissions?.onAdded?.addListener(changed);
    permissions?.onRemoved?.addListener(changed);
    if (forgets) window.addEventListener('focus', changed);
    return () => {
      permissions?.onAdded?.removeListener(changed);
      permissions?.onRemoved?.removeListener(changed);
      window.removeEventListener('focus', changed);
    };
  }, [recheck]);

  useEffect(() => {
    let active = true;
    const origin = pageOrigin(activeUrl);
    void Promise.all([
      Promise.all(
        CATALOG_SITES.map(async (site) => [site.id, await holdsAny(site.origins)] as const),
      ),
      origin ? holdsOrigin(origin) : false,
    ]).then(([answers, page]) => {
      if (!active) return;
      setGranted(new Set(answers.filter(([, held]) => held).map(([id]) => id)));
      setPageGranted(page);
    });
    return () => {
      active = false;
    };
  }, [activeUrl, checks]);

  const { pluginManifests, pluginState, legacySettings } = plugins;
  const name = useCallback(
    (plugin: PluginManifest) => displayName(pickLocalized(plugin, 'name', language)),
    [language],
  );
  const enabledPlugins = useMemo(
    () =>
      pluginManifests.filter(
        (plugin) => effectivePluginView(plugin, pluginState, legacySettings).enabled,
      ),
    [legacySettings, pluginManifests, pluginState],
  );

  const rows = useMemo(
    (): readonly CatalogSiteRow[] =>
      CATALOG_SITES.map((site) => {
        const urls = site.hosts.map((host) => `https://${host}/`);
        const here = (plugin: PluginManifest) =>
          urls.some((url) => matchesAnyPattern(url, plugin.matches));
        const prompt = siteCoverageOn(coverage.customWebsites, site);
        const promptPlugin = pluginManifests.find(
          (plugin) => isPromptPlugin(plugin) && here(plugin),
        );
        // Counted once: Prompt Manager's row is its coverage entry, not a plugin-state entry.
        const own = enabledPlugins.filter(
          (plugin) => !OFFICIAL_IDS.has(plugin.id) && !isPromptPlugin(plugin) && here(plugin),
        );
        // A feature for every site (visual effects) never asks for a site itself:
        // it is on there while another feature brings Voyager's page script.
        const riding =
          prompt || own.length > 0
            ? enabledPlugins.filter((plugin) => OFFICIAL_IDS.has(plugin.id) && here(plugin))
            : [];
        return {
          site,
          access: granted === null ? 'unknown' : granted.has(site.id) ? 'granted' : 'none',
          features: [
            ...(prompt ? [promptPlugin ? name(promptPlugin) : t('promptManagerOptions')] : []),
            ...own.map(name),
            ...riding.map(name),
          ],
        };
      }),
    [coverage.customWebsites, enabledPlugins, granted, name, pluginManifests, t],
  );

  const otherWebsites = useMemo(
    () => otherWebsiteEntries(coverage.customWebsites),
    [coverage.customWebsites],
  );
  const pageWebsite = useMemo(() => otherWebsiteForUrl(activeUrl), [activeUrl]);

  const promptPlugin = useMemo(() => {
    const id = promptCoverageBindingForUrl(activeUrl)?.pluginId;
    return pluginManifests.find((plugin) => plugin.id === id);
  }, [activeUrl, pluginManifests]);
  const promptSwitch = usePromptSwitch({
    activeUrl,
    coverage,
    pageGranted: onActivePage || pageGranted,
    name: promptPlugin ? name(promptPlugin) : t('promptManagerOptions'),
    t,
    onUndoOffer,
    onSettled: recheck,
  });

  const actions = useSiteAccessActions({
    coverage,
    enabledPlugins,
    t,
    onUndoOffer,
    onSettled: recheck,
  });

  const handedOver = useMemo(() => {
    const plugin = handoff && pluginManifests.find(({ id }) => id === handoff.pluginId);
    return plugin && handoff ? { plugin, name: name(plugin), pageUrl: handoff.pageUrl } : null;
  }, [handoff, name, pluginManifests]);

  return { rows, otherWebsites, pageWebsite, promptSwitch, handedOver, ...actions };
}

export type SiteAccess = ReturnType<typeof useSiteAccess>;

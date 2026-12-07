import type { ComponentProps } from 'react';

import { CHATGPT_EXPORT_PLUGIN_ID } from '@/features/plugins/builtin/chatgptExport/openMessage';
import { isPluginEnabled } from '@/features/plugins/storage/pluginDefaults';
import type { TranslationKey } from '@/utils/translations';

import { CatalogTimelineOptions } from './components/CatalogTimelineOptions';
import { PluginSiteSettings } from './components/PluginSiteSettings';
import type { useActivePopupTab } from './hooks/useActivePopupTab';
import {
  type CatalogTimelineSettings,
  catalogTimelineSettingKeys,
} from './hooks/useCatalogTimelineSettings';
import type { usePopupPlugins } from './hooks/usePopupPlugins';
import type { PromptDataTransferController } from './hooks/usePromptDataTransfer';
import type { PromptSwitch } from './hooks/usePromptSwitch';
import { PluginSiteOfficialRows } from './officialPlugins/PluginSiteOfficialRows';
import type { useOfficialPluginList } from './officialPlugins/useOfficialPluginList';

export interface PopupPluginSiteHostProps {
  readonly promptSwitch: PromptSwitch | null;
  readonly promptTransfer: PromptDataTransferController;
  readonly plugins: ReturnType<typeof usePopupPlugins>;
  readonly tab: ReturnType<typeof useActivePopupTab>;
  readonly catalogTimeline: CatalogTimelineSettings | null;
  readonly onViewStarredHistory: () => void;
  readonly officialRows: ComponentProps<typeof PluginSiteOfficialRows>['rows'];
  readonly officialPlugins: ReturnType<typeof useOfficialPluginList>;
  readonly sourceTabId?: number;
  readonly language: string;
  readonly rtl?: 'rtl';
  readonly t: (key: TranslationKey) => string;
}

export function PopupPluginSiteHost({
  promptSwitch,
  promptTransfer,
  plugins,
  tab,
  catalogTimeline,
  onViewStarredHistory,
  officialRows,
  officialPlugins,
  sourceTabId,
  language,
  rtl,
  t,
}: PopupPluginSiteHostProps) {
  // A plugin site's rail is a row of its plugin list; its options open under that row.
  const timelineRail = catalogTimeline
    ? {
        pluginId: catalogTimeline.pluginId,
        settingKeys: catalogTimelineSettingKeys(catalogTimeline),
        render: (ownedSettingKeys: readonly string[], name: string, enabled: boolean) => (
          <CatalogTimelineOptions
            timeline={catalogTimeline}
            ownedSettingKeys={ownedSettingKeys}
            name={name}
            railEnabled={enabled}
            onViewStarredHistory={onViewStarredHistory}
            language={language}
            t={t}
          />
        ),
      }
    : undefined;
  return (
    <PluginSiteSettings
      promptSwitch={promptSwitch}
      promptDataTransfer={promptTransfer}
      plugins={{
        manifests: plugins.siteScopedManifests,
        loading: plugins.pluginsLoading,
        onRefresh: plugins.refresh,
        refreshing: plugins.pluginsRefreshing,
        activeUrl: tab.activeUrl,
        sourceIds: plugins.pluginSourceIds,
        blockedUpdates: plugins.pluginBlockedUpdates,
        catalogHost: plugins.pluginCatalogHost,
        statuses: plugins.pluginStatuses,
        timelineRail,
        officialRows: (
          <PluginSiteOfficialRows
            rows={officialRows}
            statuses={plugins.pluginStatuses}
            nameSources={plugins.siteScopedManifests}
            onToggle={officialPlugins.setEnabled}
            onSettingsChange={officialPlugins.setSettings}
            panelIo={{
              values: officialPlugins.panelValues,
              write: officialPlugins.writePanel,
            }}
            language={language}
            t={t}
          />
        ),
      }}
      exportEntry={{
        enabled: isPluginEnabled(plugins.pluginState, CHATGPT_EXPORT_PLUGIN_ID),
        activeTabId: tab.activeTabId,
        onOpened: sourceTabId === undefined ? () => window.close() : undefined,
      }}
      dir={rtl}
      t={t}
    />
  );
}

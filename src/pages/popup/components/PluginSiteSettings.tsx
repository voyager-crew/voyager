import type { ComponentProps } from 'react';

import { Card, CardContent } from '@/components/ui/card';
import { CHATGPT_EXPORT_PLUGIN_ID } from '@/features/plugins/builtin/chatgptExport/openMessage';
import type { TranslationKey } from '@/utils/translations';

import { BRIDGE_PLUGIN_IDS } from '../hooks/useBridgeStatus';
import { popupSectionAnchorId } from '../hooks/usePopupSections';
import type { PromptDataTransferController } from '../hooks/usePromptDataTransfer';
import type { PromptSwitch } from '../hooks/usePromptSwitch';
import { ChatGptBridgeCard } from './ChatGptBridgeCard';
import { ChatGptExportCard } from './ChatGptExportCard';
import { CreateYourOwnLine } from './CreateYourOwnLine';
import { GoogleAiBridgeCard } from './GoogleAiBridgeCard';
import { LocalPluginsPanel } from './LocalPluginsPanel';
import { PluginManager } from './PluginManager';
import { PromptDataTransfer } from './PromptDataTransfer';

export function PluginSiteSettings({
  promptSwitch,
  promptDataTransfer,
  plugins,
  exportEntry,
  dir,
  t,
}: {
  /** Prompt Manager's switch on the open page; null where no catalog plugin binds its host. */
  promptSwitch: PromptSwitch | null;
  promptDataTransfer: PromptDataTransferController;
  plugins: ComponentProps<typeof PluginManager>;
  /** Enabled state and target tab for the ChatGPT export card. */
  exportEntry?: {
    enabled: boolean;
    activeTabId: number | null;
    onOpened?: () => void;
  };
  /** The popup sets no direction, so the My creations card mirrors itself for RTL languages. */
  dir?: 'rtl';
  t: (key: TranslationKey) => string;
}) {
  // Listed only where the exporter's `matches` cover the active tab (ChatGPT).
  const exportPlugin = plugins.manifests.find((plugin) => plugin.id === CHATGPT_EXPORT_PLUGIN_ID);
  // Likewise ChatGPT-only; the card itself stays hidden until the builtin is on.
  const hasBridgePlugin = plugins.manifests.some((plugin) => BRIDGE_PLUGIN_IDS.includes(plugin.id));
  return (
    <>
      {hasBridgePlugin && <ChatGptBridgeCard t={t} />}
      {hasBridgePlugin && <GoogleAiBridgeCard t={t} order={0} />}
      {exportPlugin && exportEntry && (
        <ChatGptExportCard
          plugin={exportPlugin}
          enabled={exportEntry.enabled}
          activeTabId={exportEntry.activeTabId}
          activeUrl={plugins.activeUrl}
          onOpened={exportEntry.onOpened}
          t={t}
        />
      )}
      {/* The shared prompt library remains available on third-party sites. */}
      <Card style={{ order: -2 }} className="p-4">
        <CardContent className="p-0">
          <PromptDataTransfer t={t} transfer={promptDataTransfer} />
        </CardContent>
      </Card>
      <div style={{ order: -1 }} className="flex flex-col gap-4">
        <PluginManager
          {...plugins}
          promptSwitch={promptSwitch}
          footer={<CreateYourOwnLine dir={dir} t={t} />}
        />
        <div id={popupSectionAnchorId('localPlugins')}>
          <LocalPluginsPanel dir={dir} t={t} activeUrl={plugins.activeUrl} />
        </div>
      </div>
    </>
  );
}

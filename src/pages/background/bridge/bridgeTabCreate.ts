/**
 * How the background opens a bridge tab on each browser (`TabsApi.create`).
 */
import type { BridgeBrowser } from '@/features/bridge/protocol';

import type { TabsApi } from './bridgeTabs';

interface CreatedTab {
  readonly id?: number;
}

export interface BridgeTabCreateApis {
  readonly createTab: (props: {
    url: string;
    active: boolean;
    openerTabId?: number;
  }) => Promise<CreatedTab | undefined>;
  readonly updateTab: (tabId: number, props: { autoDiscardable: boolean }) => Promise<unknown>;
  /** The selected tab of the window `createTab` opens into. */
  readonly activeTab: () => Promise<CreatedTab | undefined>;
}

/**
 * Firefox never hydrates Gemini's turns or mode switcher in a tab that was
 * opened in the background and never selected. A background request there opens
 * a selected tab in the current window instead; selecting a tab does not raise
 * the window. The tab the user had selected becomes its opener, so with
 * `browser.tabs.selectOwnerOnClose` (on by default) Firefox returns to it when
 * the bridge closes its tab. Every other request, and every other browser, opens
 * the tab as asked.
 */
export function createBridgeTabOpener(
  browser: BridgeBrowser,
  apis: BridgeTabCreateApis,
): TabsApi['create'] {
  const open = async (props: { url: string; active: boolean }) => {
    if (browser !== 'firefox' || props.active) return apis.createTab(props);
    const openerTabId = (await apis.activeTab().catch(() => undefined))?.id;
    if (openerTabId === undefined) return apis.createTab({ url: props.url, active: true });
    // The opener must share the new tab's window; the user may switch windows in between.
    return apis
      .createTab({ url: props.url, active: true, openerTabId })
      .catch(() => apis.createTab({ url: props.url, active: true }));
  };
  return async (props) => {
    const tab = await open(props);
    // A Pro reply can take hours in a background tab; Memory Saver would discard it mid-wait.
    if (tab?.id !== undefined) {
      await apis.updateTab(tab.id, { autoDiscardable: false }).catch(() => undefined);
    }
    return tab;
  };
}

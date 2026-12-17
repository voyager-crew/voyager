/**
 * How the background opens a bridge tab on each browser (`TabsApi.create`).
 */
import type { BridgeBrowser } from '@/features/bridge/protocol';

import type { TabsApi } from './bridgeTabs';

interface CreatedTab {
  readonly id?: number;
}

export interface BridgeTabCreateApis {
  readonly createTab: (props: { url: string; active: boolean }) => Promise<CreatedTab | undefined>;
  readonly updateTab: (tabId: number, props: { autoDiscardable: boolean }) => Promise<unknown>;
  /** `windows.create`; absent where the browser has no windows API. */
  readonly createWindow?: (props: {
    url: string;
  }) => Promise<{ tabs?: readonly CreatedTab[] } | undefined>;
}

/**
 * Firefox never hydrates Gemini's turns or mode switcher in a tab that was
 * opened in the background and never selected. A background request there opens
 * the tab as the only, selected tab of its own window instead; removing that tab
 * closes the window. Firefox ignores `focused: false` on `windows.create`
 * (deprecated: "Opening inactive windows is not supported"), so that window
 * comes to the front. Every other request, and every other browser, opens a
 * plain tab.
 */
export function createBridgeTabOpener(
  browser: BridgeBrowser,
  apis: BridgeTabCreateApis,
): TabsApi['create'] {
  const keepLoaded = async (tab: CreatedTab | undefined) => {
    // A Pro reply can take hours in a background tab; Memory Saver would discard it mid-wait.
    if (tab?.id !== undefined) {
      await apis.updateTab(tab.id, { autoDiscardable: false }).catch(() => undefined);
    }
    return tab;
  };
  return async (props) => {
    if (browser === 'firefox' && !props.active && apis.createWindow) {
      const win = await apis.createWindow({ url: props.url });
      return keepLoaded(win?.tabs?.[0]);
    }
    return keepLoaded(await apis.createTab(props));
  };
}

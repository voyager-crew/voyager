/**
 * ChatGPT's folders as the page runs them: the bundled catalog plugin mounted
 * by `PluginHost` on ChatGPT's bundled `site.json`, over an in-memory
 * `chrome.storage`, on the sidebar `chatgpt/chatgptSidebarFixture.ts` rebuilds
 * from a live capture. Unlike every other site's folders, ChatGPT's are on
 * until the user turns them off, so a page with no stored plugin state runs them.
 *
 * Each test file mocks `webextension-polyfill` to read `globalThis.chrome.storage`.
 */
import { StorageKeys } from '@/core/types/common';
import type { FolderData } from '@/core/types/folder';
import { ROOT_CONVERSATIONS_ID } from '@/features/folder/constants';

import { type FixtureRow, makeRows } from './chatgpt/chatgptSidebarFixture';
import { createFolderHarness } from './folderPage';

export { type Page, nextPass } from './folderPage';

export const PLUGIN_ID = 'voyager.chatgpt-folders';
export const SECTION = '.gv-chatgpt-folder-section';
export const FAB = '.gv-floating-fab';
export const PANEL = '.gv-floating-folder-panel';
export const PICKER = '.gv-chatgpt-folder-picker';
export const ENTRY = '[data-gv-chatgpt-move-to-folder]';
export const FILED_ATTRIBUTE = 'data-gv-chatgpt-filed';
export const HIDE_STYLE = 'style[data-gv-chatgpt-hide-filed]';

export const ROWS = makeRows(4);
export const [FILED, TARGET, OTHER, FILED_LEGACY] = ROWS;

export const ref = (row: FixtureRow, title = row.title, origin = 'https://chatgpt.com') => ({
  conversationId: `chatgpt:conv:${row.id}`,
  title,
  url: `${origin}/c/${row.id}`,
  addedAt: 1,
});

/**
 * What an earlier build stored: a chat under an old title, one filed on
 * chat.openai.com, and a cleared colour in ChatGPT's own `'default'` shape.
 */
export const DATA: FolderData = {
  folders: [
    { id: 'f1', name: 'Thesis', parentId: null, isExpanded: true, createdAt: 1, updatedAt: 1 },
    {
      id: 'f2',
      name: 'Reading',
      parentId: null,
      isExpanded: true,
      createdAt: 1,
      updatedAt: 1,
      color: 'default',
    },
  ],
  folderContents: {
    f1: [ref(FILED, 'Old title'), ref(FILED_LEGACY, FILED_LEGACY.title, 'https://chat.openai.com')],
    f2: [],
    [ROOT_CONVERSATIONS_ID]: [],
  },
};

export const { installStorage, restoreStorage, openPage } = createFolderHarness({
  pluginId: PLUGIN_ID,
  dataKey: StorageKeys.FOLDER_DATA_CHATGPT,
  seed: DATA,
});

/** The ids of the Recents rows the hiding rule hides; jsdom does not cascade `:has()`, so this matches it. */
export function hiddenIds(): string[] {
  const css = document.querySelector(HIDE_STYLE)?.textContent ?? '';
  const selector = css.slice(0, css.lastIndexOf('{')).trim();
  if (!selector) return [];
  return [...document.querySelectorAll(selector)].map((row) =>
    row.getAttribute('data-sidebar-chatgpt-conversation-key')!.replace('chatgpt:conversation:', ''),
  );
}

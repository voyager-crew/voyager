/**
 * DeepSeek's folders as the page runs them: the bundled catalog plugin
 * mounted by `PluginHost` on DeepSeek's bundled `site.json`, over an in-memory
 * `chrome.storage`. The sidebar is DeepSeek's as observed live (2026-10-19),
 * with neutral classes in place of its build hashes: only `ds-*` names and the
 * conversation links are real, and nothing else may be relied on.
 *
 * Each test file mocks `webextension-polyfill` to read `globalThis.chrome.storage`.
 */
import { StorageKeys } from '@/core/types/common';
import type { FolderData } from '@/core/types/folder';
import { ROOT_CONVERSATIONS_ID } from '@/features/folder/constants';

import { createFolderHarness } from './folderPage';
export { type Page, nextPass } from './folderPage';

export const PLUGIN_ID = 'voyager.deepseek-folders';
export const GUIDE_ID = 'deepseek-folders-sidebar-intro-v1';
export const SECTION = '.gv-deepseek-folder-section';
export const FAB = '.gv-floating-fab';
export const PANEL = '.gv-floating-folder-panel';
export const FILED_ATTRIBUTE = 'data-gv-deepseek-filed';

export const ROWS = ['Notes', 'Plans', 'Ideas'].map((title, i) => ({
  id: `08d7829${i}-6c6c-4ea9-b796-1274249b885b`,
  title,
}));
export type Row = (typeof ROWS)[number];

export const ref = (row: Row, title = row.title) => ({
  conversationId: `deepseek:conv:${row.id}`,
  title,
  url: `https://chat.deepseek.com/a/chat/s/${row.id}`,
  addedAt: 1,
});

/** What an earlier build stored: one folder holding the first row under an old title. */
export const DATA: FolderData = {
  folders: [
    { id: 'f1', name: 'Work', parentId: null, isExpanded: true, createdAt: 1, updatedAt: 1 },
  ],
  folderContents: { f1: [ref(ROWS[0], 'Old title')], [ROOT_CONVERSATIONS_ID]: [] },
};

function link(row: Row): string {
  return `<a class="row" href="/a/chat/s/${row.id}" tabindex="0"><div class="ds-focus-ring"></div><div class="title">${row.title}</div><div><div role="button" class="ds-button"></div></div></a>`;
}

/** DeepSeek's sidebar, plus a reply that links to a chat inside the message list. */
export function mountSidebar(): { sidebar: HTMLElement; list: HTMLElement } {
  const root = document.createElement('div');
  root.innerHTML = `<div class="sidebar"><div class="logo"></div>
    <div class="ds-scroll-area outer"><div class="ds-scroll-area inner"><div class="list">
      <div class="group"><div class="heading">30 days</div>${link(ROWS[0])}${link(ROWS[1])}</div>
      <div class="group"><div class="heading">2026-09</div>${link(ROWS[2])}</div>
    </div></div></div></div>
    <div class="ds-virtual-list ds-scroll-area"><a href="/a/chat/s/${ROWS[2].id}">a link in a reply</a></div>`;
  document.body.append(root);
  return {
    sidebar: root.querySelector<HTMLElement>('.sidebar')!,
    list: root.querySelector<HTMLElement>('.list')!,
  };
}

export const { installStorage, restoreStorage, openPage } = createFolderHarness({
  pluginId: PLUGIN_ID,
  dataKey: StorageKeys.FOLDER_DATA_DEEPSEEK,
  seed: DATA,
  guideId: GUIDE_ID,
});

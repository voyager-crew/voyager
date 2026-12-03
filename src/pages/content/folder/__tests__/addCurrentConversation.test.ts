/**
 * A folder's "Add current conversation" files the open Gemini chat from
 * the page route and title alone, so it works where Voyager cannot read
 * Gemini's sidebar and the folders fall back to the floating panel (#1135).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type AccountScope,
  accountIsolationService,
  buildScopedFolderStorageKey,
} from '@/core/services/AccountIsolationService';
import { StorageKeys } from '@/core/types/common';
import { ROOT_CONVERSATIONS_ID } from '@/features/folder/constants';
import { toastDriver } from '@/tests/toastDriver';

import { FolderStore } from '../FolderStore';
import { menuItem, menuItemLabels, treeDriver } from '../floatingTree/__tests__/treeDriver';
import * as storageAdapters from '../storage/FolderStorageAdapter';
import type { ConversationReference, FolderData } from '../types';
import { showGeminiAccount } from './geminiAccountControl';
import { FolderManager } from './geminiFolderManager';
import { mountSidebar } from './sidebarRuntimeHarness';
import { sidebarTree } from './sidebarTreeDriver';

vi.mock('webextension-polyfill', () => ({ default: chrome }));
vi.mock('@/utils/i18n', () => ({
  onCachedLanguageChange: () => () => {},
  getTranslationSync: (key: string) => key,
  getTranslationSyncUnsafe: (key: string) => key,
  initI18n: () => Promise.resolve(),
}));

const PANEL = 'gv-floating-folder-panel';
const ADD_CURRENT = 'floatingPanelAddCurrentHere';
const ALREADY = 'floatingPanelAlreadyInFolder';
const HEX = 'abcdef0123456789';

function storedData(): FolderData {
  return {
    folders: [
      { id: 'work', name: 'Work', parentId: null, isExpanded: true, createdAt: 1, updatedAt: 1 },
    ],
    folderContents: { work: [] },
  };
}

type Surface = 'floating' | 'sidebar' | 'fallback';

describe('adding the open Gemini conversation from a folder menu', () => {
  let manager: FolderManager | null = null;
  let adapter: storageAdapters.IFolderStorageAdapter;

  async function open(surface: Surface) {
    vi.mocked(chrome.storage.sync.get).mockImplementation(async (keys) => ({
      ...(keys && typeof keys === 'object' && !Array.isArray(keys) ? keys : {}),
      [StorageKeys.FOLDER_FLOATING_MODE_ENABLED]: surface === 'floating',
      [StorageKeys.FOLDER_FLOATING_OPEN_ON_START]: true,
    }));
    if (surface !== 'fallback') mountSidebar();
    manager = new FolderManager();
    const started = manager.init();
    // Without Gemini's sidebar, start waits for it, then the fallback opens past its grace.
    await vi.advanceTimersByTimeAsync(surface === 'fallback' ? 30_000 : 0);
    await started;
    if (surface === 'sidebar') {
      return sidebarTree(document.querySelector('.gv-folder-container'));
    }
    const root = document.querySelector<HTMLElement>(`.${PANEL}`)?.shadowRoot;
    if (!root) throw new Error('Expected the floating panel to be open');
    return treeDriver({ root, rootBucketId: ROOT_CONVERSATIONS_ID });
  }

  async function addCurrentTo(tree: ReturnType<typeof treeDriver>, folder: string) {
    tree.openMenuByRightClick(folder);
    menuItem(ADD_CURRENT).click();
    await vi.advanceTimersByTimeAsync(0);
  }

  function saved(): { key: string; work: ConversationReference[] } | null {
    const call = vi.mocked(adapter.saveData).mock.calls.at(-1);
    if (!call) return null;
    const [key, data] = call as [string, FolderData];
    return { key, work: data.folderContents.work ?? [] };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    document.body.innerHTML = '';
    document.title = 'Trip plan - Google Gemini';
    history.replaceState({}, '', `/u/1/app/${HEX}`);
    vi.mocked(chrome.storage.local.get).mockImplementation(async () => ({}));
    vi.mocked(chrome.storage.local.set).mockResolvedValue();
    vi.mocked(chrome.storage.sync.set).mockResolvedValue();
    vi.spyOn(accountIsolationService, 'isIsolationEnabled').mockResolvedValue(false);
    adapter = {
      init: vi.fn(async () => {}),
      loadData: vi.fn(async () => storedData()),
      saveData: vi.fn(async () => true),
      removeData: vi.fn(async () => {}),
      getBackendName: () => 'test-memory',
    };
    vi.spyOn(storageAdapters, 'createFolderStorageAdapter').mockReturnValue(adapter);
    vi.spyOn(FolderStore.prototype, 'initializeConversationActivityTracking').mockResolvedValue();
  });

  afterEach(() => {
    manager?.destroy();
    manager = null;
    document.body.innerHTML = '';
    document.title = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(['floating', 'sidebar', 'fallback'] as const)(
    'files the open chat from the %s tree as the native menu stores it, once',
    async (surface) => {
      const tree = await open(surface);
      if (surface === 'fallback') {
        // No Gemini sidebar: neither its rows nor its ⋮ menus can file anything.
        expect(document.querySelector('.gv-folder-container')).toBeNull();
      }

      await addCurrentTo(tree, 'Work');

      expect(saved()?.work).toEqual([
        {
          conversationId: HEX,
          title: 'Trip plan',
          url: `https://gemini.google.com/u/1/app/${HEX}`,
          addedAt: expect.any(Number),
          lastOpenedAt: expect.any(Number),
          sortIndex: expect.any(Number),
        },
      ]);
      expect(toastDriver.find('chatgptFoldersAdded')?.tone).toBe('success');

      // Filed now: the item shows done, and a press on it adds nothing.
      tree.openMenuByRightClick('Work');
      expect(menuItemLabels()).not.toContain(ADD_CURRENT);
      const done = menuItem(ALREADY);
      expect(done.getAttribute('aria-disabled')).toBe('true');
      done.click();
      await vi.advanceTimersByTimeAsync(0);

      expect(saved()?.work).toHaveLength(1);
      expect(toastDriver.find('chatgptFoldersAlreadyFiled')).toBeUndefined();
    },
  );

  it('does not offer the item on the new-chat page, which has no conversation', async () => {
    history.replaceState({}, '', '/u/1/app');
    const tree = await open('floating');

    tree.openMenuByRightClick('Work');

    expect(menuItemLabels()).not.toContain(ADD_CURRENT);
    expect(menuItemLabels()).toContain('floatingPanelRenameFolder');
  });

  it("files a Gem chat into the page account's folders, without the account slot under isolation", async () => {
    const scope: AccountScope = {
      accountKey: 'email:a',
      accountId: 1,
      routeUserId: '1',
      emailHash: 'a',
    };
    vi.mocked(accountIsolationService.isIsolationEnabled).mockResolvedValue(true);
    vi.spyOn(accountIsolationService, 'resolveAccountScope').mockResolvedValue(scope);
    showGeminiAccount('a@example.com');
    history.replaceState({}, '', `/u/1/gem/coding-partner/${HEX}`);
    const tree = await open('floating');

    await addCurrentTo(tree, 'Work');

    expect(saved()).toEqual({
      key: buildScopedFolderStorageKey('email:a'),
      work: [
        expect.objectContaining({
          conversationId: HEX,
          url: `https://gemini.google.com/gem/coding-partner/${HEX}`,
          isGem: true,
          gemId: 'coding-partner',
        }),
      ],
    });
  });
});

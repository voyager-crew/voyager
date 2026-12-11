import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FolderCommands } from '@/features/folder/commands/folderCommands';
import { sectionToolbarIcon } from '@/features/plugins/verbs/folders/sectionHeader';

import { NativeConversationMenus } from '../NativeConversationMenus';
import { createFolderDialogs } from '../folderDialogs';
import { openNativeRename } from '../gemini/nativeRename';
import { NativeArchivedRows } from '../nativeArchivedRows';
import { isOutsideFolderSelection } from '../selectionBoundaries';
import { SelectionToolbarHost } from '../selectionToolbar';
import { mountReactGeminiSidebar } from './reactSidebarFixture';

vi.mock('@/utils/i18n', () => ({
  getTranslationSyncUnsafe: (key: string) =>
    key === 'batch_delete_match_patterns'
      ? 'delete,刪除,確認'
      : key === 'folder_rename'
        ? '重新命名'
        : key,
}));

function makeVisible(el: HTMLElement, parent: HTMLElement = document.body): void {
  Object.defineProperty(el, 'offsetParent', { configurable: true, get: () => parent });
}

function createBaseUiMenu(
  id: string,
  items: Array<{ icon?: string; svg?: boolean; label: string; onClick?: () => void }>,
): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.setAttribute('role', 'presentation');
  const panel = document.createElement('div');
  panel.setAttribute('role', 'menu');
  panel.id = id;

  for (const spec of items) {
    const item = document.createElement('div');
    item.setAttribute('role', 'menuitem');
    const iconHtml = spec.svg
      ? '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>'
      : `<span aria-hidden="true">${spec.icon ?? ''}</span>`;
    item.innerHTML = `<div><div>${iconHtml}</div><div><span>${spec.label}</span></div></div>`;
    makeVisible(item, panel);
    if (spec.onClick) item.addEventListener('click', spec.onClick);
    panel.appendChild(item);
  }

  wrapper.appendChild(panel);
  document.body.appendChild(wrapper);
  return panel;
}

describe('Base UI conversation menu actions on Gemini React sidebar', () => {
  let originalPath: string;

  beforeEach(() => {
    vi.useFakeTimers();
    originalPath = window.location.pathname + window.location.search;
    window.history.replaceState({}, '', '/u/0/app/0000000000000000');
  });

  afterEach(() => {
    document.body.replaceChildren();
    window.history.replaceState({}, '', originalPath);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each([
    { mode: 'ligature icon', icon: 'edit', svg: false, label: 'Edit chat' },
    { mode: 'localized SVG label', icon: undefined, svg: true, label: '重新命名' },
  ])(
    'clicks Base UI Rename ($mode) from an archived folder row and restores hidden state',
    async ({ icon, svg, label }) => {
      const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 2 });
      const row = rows[0];
      const id = ids[0];
      const trigger = document.createElement('button');
      trigger.setAttribute('data-test-id', 'actions-menu-button');
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.setAttribute('aria-expanded', 'false');
      row.appendChild(trigger);

      let renameClicked = false;
      let menuPanel: HTMLElement | null = null;
      trigger.addEventListener('click', () => {
        trigger.setAttribute('aria-expanded', 'true');
        trigger.setAttribute('aria-controls', 'base-ui-rename-menu');
        menuPanel = createBaseUiMenu('base-ui-rename-menu', [
          { icon: 'share_2', label: '共用' },
          { icon: 'push_pin', label: '釘選' },
          {
            icon,
            svg,
            label,
            onClick: () => {
              renameClicked = true;
              window.setTimeout(() => menuPanel?.parentElement?.remove(), 80);
            },
          },
          { icon: 'delete', label: '刪除' },
        ]);
      });

      const archivedRows = new NativeArchivedRows({
        getSidebar: () => sidenav,
        isHidingArchived: () => true,
        isInFolders: (convId) => convId === `c_${id}`,
      });
      archivedRows.applyAll(rows);
      expect(row.classList.contains('gv-conversation-archived')).toBe(true);

      const menus = new NativeConversationMenus({
        getContext: () => ({
          sidebar: sidenav,
          storageKey: 'gvFolderData:test',
          accountIsolationEnabled: false,
          isDestroyed: false,
        }),
        onMoveToFolder: vi.fn(),
        onConfirmedDelete: vi.fn(),
      });
      const run = vi.fn(async () => ({ kind: 'saved' as const }));
      const commands = { run } as unknown as FolderCommands;

      try {
        const pending = openNativeRename(
          {
            conversationId: `c_${id}`,
            title: 'Old custom title',
            url: `https://gemini.google.com/app/${id}`,
            addedAt: 1,
          },
          { sidebar: sidenav, archivedRows, menus, commands },
        );

        await vi.advanceTimersByTimeAsync(40);
        // Menu is still animating out: row stays visible so Floating UI never flashes to (0, 0).
        expect(renameClicked).toBe(true);
        expect(row.classList.contains('gv-conversation-archived')).toBe(false);

        await vi.advanceTimersByTimeAsync(80);
        expect(await pending).toBe(true);
        expect(run).toHaveBeenCalledWith({
          kind: 'restoreNativeTitle',
          conversationId: id,
          nativeTitle: 'Secret chat 1',
        });
        expect(row.classList.contains('gv-conversation-archived')).toBe(true);
      } finally {
        menus.stop();
      }
    },
  );

  it('closes a dangling Base UI menu with Escape when Rename times out', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const row = rows[0];
    const id = ids[0];
    const trigger = document.createElement('button');
    trigger.setAttribute('data-test-id', 'actions-menu-button');
    row.appendChild(trigger);

    let escaped = false;
    trigger.addEventListener('click', () => {
      const panel = createBaseUiMenu('base-ui-timeout-menu', [
        { icon: 'share_2', label: '共用' },
        { icon: 'push_pin', label: '釘選' },
      ]);
      panel.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') escaped = true;
      });
    });

    const archivedRows = new NativeArchivedRows({
      getSidebar: () => sidenav,
      isHidingArchived: () => true,
      isInFolders: () => true,
    });
    archivedRows.applyAll(rows);

    const menus = new NativeConversationMenus({
      getContext: () => ({
        sidebar: sidenav,
        storageKey: 'gvFolderData:test',
        accountIsolationEnabled: false,
        isDestroyed: false,
      }),
      onMoveToFolder: vi.fn(),
      onConfirmedDelete: vi.fn(),
    });
    const commands = { run: vi.fn() } as unknown as FolderCommands;

    try {
      const pending = openNativeRename(
        {
          conversationId: `c_${id}`,
          title: 'Secret chat 1',
          url: `https://gemini.google.com/app/${id}`,
          addedAt: 1,
        },
        { sidebar: sidenav, archivedRows, menus, commands },
      );
      await vi.advanceTimersByTimeAsync(4000);
      expect(await pending).toBe(false);
      expect(escaped).toBe(true);
      expect(row.classList.contains('gv-conversation-archived')).toBe(true);
    } finally {
      menus.stop();
    }
  });

  it('completes programmatic batch delete through Base UI menu and role="dialog" confirmation', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const row = rows[0];
    const id = ids[0];
    const trigger = document.createElement('button');
    trigger.setAttribute('data-test-id', 'actions-menu-button');
    row.appendChild(trigger);

    let confirmed = false;
    trigger.addEventListener('click', () => {
      const panel = createBaseUiMenu('base-ui-delete-menu', [
        { icon: 'share_2', label: '共用' },
        {
          svg: true,
          label: '刪除',
          onClick: () => {
            panel.parentElement?.remove();
            const dialog = document.createElement('div');
            dialog.setAttribute('role', 'dialog');
            const cancelBtn = document.createElement('button');
            cancelBtn.textContent = '取消';
            const confirmBtn = document.createElement('button');
            confirmBtn.textContent = '刪除';
            makeVisible(cancelBtn, dialog);
            makeVisible(confirmBtn, dialog);
            confirmBtn.addEventListener('click', () => {
              confirmed = true;
              dialog.remove();
            });
            dialog.append(cancelBtn, confirmBtn);
            document.body.appendChild(dialog);
          },
        },
      ]);
    });

    const menus = new NativeConversationMenus({
      getContext: () => ({
        sidebar: sidenav,
        storageKey: 'gvFolderData:test',
        accountIsolationEnabled: false,
        isDestroyed: false,
      }),
      onMoveToFolder: vi.fn(),
      onConfirmedDelete: vi.fn(),
    });

    try {
      const pending = menus.deleteConversation(id);
      await vi.advanceTimersByTimeAsync(1500);
      expect(await pending).toBe(true);
      expect(confirmed).toBe(true);
    } finally {
      menus.stop();
    }
  });

  it('tracks manual deletion from a Base UI menuitem and confirms through role="dialog"', () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const row = rows[0];
    const id = ids[0];
    const trigger = document.createElement('button');
    trigger.setAttribute('data-test-id', 'actions-menu-button');
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', 'base-ui-manual-delete-menu');
    row.appendChild(trigger);

    const onConfirmedDelete = vi.fn();
    const menus = new NativeConversationMenus({
      getContext: () => ({
        sidebar: sidenav,
        storageKey: 'gvFolderData:test',
        accountIsolationEnabled: false,
        isDestroyed: false,
      }),
      onMoveToFolder: vi.fn(),
      onConfirmedDelete,
    });
    menus.startTracking();
    menus.observePanels();

    try {
      const panel = createBaseUiMenu('base-ui-manual-delete-menu', [
        { icon: 'edit', label: '重新命名' },
        { icon: 'delete', label: '刪除' },
      ]);
      const deleteItem = panel.querySelectorAll<HTMLElement>('[role="menuitem"]')[1];
      deleteItem.click();

      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      const confirmBtn = document.createElement('button');
      confirmBtn.textContent = '刪除';
      dialog.appendChild(confirmBtn);
      document.body.appendChild(dialog);
      confirmBtn.click();

      row.remove();
      vi.advanceTimersByTime(600);
      expect(onConfirmedDelete).toHaveBeenCalledExactlyOnceWith(id);
    } finally {
      menus.stop();
    }
  });

  it('treats clicks inside Base UI role="menu" and role="dialog" as inside folder selection', () => {
    const { sidenav } = mountReactGeminiSidebar({ rows: 1 });
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('div');
    item.setAttribute('role', 'menuitem');
    menu.appendChild(item);

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const confirmBtn = document.createElement('button');
    dialog.appendChild(confirmBtn);

    const outside = document.createElement('div');
    document.body.append(menu, dialog, outside);

    expect(isOutsideFolderSelection(item, sidenav, null, false)).toBe(false);
    expect(isOutsideFolderSelection(confirmBtn, sidenav, null, false)).toBe(false);
    expect(isOutsideFolderSelection(outside, sidenav, null, false)).toBe(true);
  });

  it('defers hiding an archived row until an open Base UI menu unmounts', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const row = rows[0];
    const id = ids[0];
    const panel = createBaseUiMenu('base-ui-filing-menu', [{ icon: 'share_2', label: '共用' }]);

    const archivedRows = new NativeArchivedRows({
      getSidebar: () => sidenav,
      isHidingArchived: () => true,
      isInFolders: (convId) => convId === `c_${id}`,
    });

    archivedRows.applyAll(rows);
    expect(row.classList.contains('gv-conversation-archived')).toBe(false);

    panel.parentElement?.remove();
    await vi.advanceTimersByTimeAsync(0);
    expect(row.classList.contains('gv-conversation-archived')).toBe(true);
  });

  it('dismisses the folder conversation rename menu even when a folder header stops propagation', () => {
    const dialogs = createFolderDialogs();
    const folderHeader = document.createElement('div');
    folderHeader.addEventListener('click', (event) => event.stopPropagation());
    document.body.appendChild(folderHeader);

    try {
      const openEvent = new MouseEvent('contextmenu', { clientX: 40, clientY: 60, bubbles: true });
      dialogs.openMenu(openEvent, [{ label: '重新命名', action: vi.fn() }], 'conversation');
      vi.advanceTimersByTime(0);

      expect(document.querySelector('.gv-folder-conversation-menu')).not.toBeNull();
      folderHeader.click();
      expect(document.querySelector('.gv-folder-conversation-menu')).toBeNull();
    } finally {
      dialogs.closeAll();
    }
  });

  it('reveals hover-mounted ⋮ triggers on React sidebar rows during batch deletion', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 2 });
    const deleted: string[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const id = ids[i];
      // Simulate Gemini React sidebar mounting ⋮ only after hover.
      row.addEventListener('pointerenter', () => {
        if (row.querySelector('[data-test-id="actions-menu-button"]')) return;
        const trigger = document.createElement('button');
        trigger.setAttribute('data-test-id', 'actions-menu-button');
        trigger.addEventListener('click', () => {
          const panel = createBaseUiMenu(`base-ui-hover-delete-${i}`, [
            {
              svg: true,
              label: '刪除',
              onClick: () => {
                panel.parentElement?.remove();
                const dialog = document.createElement('div');
                dialog.setAttribute('role', 'dialog');
                const confirmBtn = document.createElement('button');
                confirmBtn.textContent = '刪除';
                makeVisible(confirmBtn, dialog);
                confirmBtn.addEventListener('click', () => {
                  deleted.push(id);
                  dialog.remove();
                  row.remove();
                });
                dialog.append(confirmBtn);
                document.body.appendChild(dialog);
              },
            },
          ]);
        });
        row.appendChild(trigger);
      });
    }

    const menus = new NativeConversationMenus({
      getContext: () => ({
        sidebar: sidenav,
        storageKey: 'gvFolderData:test',
        accountIsolationEnabled: false,
        isDestroyed: false,
      }),
      onMoveToFolder: vi.fn(),
      onConfirmedDelete: vi.fn(),
    });

    try {
      const first = menus.deleteConversation(ids[0]);
      await vi.advanceTimersByTimeAsync(1500);
      expect(await first).toBe(true);

      const second = menus.deleteConversation(ids[1]);
      await vi.advanceTimersByTimeAsync(1500);
      expect(await second).toBe(true);

      expect(deleted).toEqual(ids);
    } finally {
      menus.stop();
    }
  });

  it('portals the floating multi-select toolbar to document.body when sidebar ancestors trap fixed positioning', () => {
    const trappedNav = document.createElement('nav');
    trappedNav.style.transform = 'translateX(0px)';
    const panel = document.createElement('div');
    panel.className = 'gv-folder-container';
    trappedNav.appendChild(panel);
    document.body.appendChild(trappedNav);

    const toolbar = new SelectionToolbarHost({
      host: () => panel,
      placement: 'floating',
      icon: sectionToolbarIcon,
    });
    panel.appendChild(toolbar.createIndicator());

    try {
      toolbar.render({
        active: true,
        count: 2,
        source: 'folder',
        onDelete: vi.fn(),
        onExit: vi.fn(),
      });

      const floatingHost = document.querySelector<HTMLElement>(
        '[data-multi-select-floating-host="true"]',
      );
      expect(floatingHost?.parentElement).toBe(document.body);
      expect(floatingHost?.classList.contains('gv-multi-select-mode')).toBe(true);
      expect(panel.classList.contains('gv-multi-select-mode')).toBe(false);

      const indicator = floatingHost?.querySelector<HTMLElement>(
        '[data-multi-select-indicator="true"]',
      );
      expect(indicator?.style.zIndex).toBe('2147483640');
      expect(floatingHost?.querySelectorAll('svg').length).toBeGreaterThanOrEqual(3);

      // Sidebar refreshes and remounts must not drop the body-level floating toolbar or its drag handle.
      toolbar.releaseFloatingIfHosted();
      toolbar.unmount();
      expect(floatingHost?.isConnected).toBe(true);
      const beforeDrag = indicator!.style.transform;
      indicator!.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }),
      );
      document.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 50, clientY: 40 }),
      );
      document.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 50, clientY: 40 }),
      );
      expect(indicator!.style.transform).not.toBe(beforeDrag);

      // If the sidebar trap clears before exiting, render() must clean up the floating host.
      trappedNav.style.transform = 'none';
      toolbar.render({
        active: false,
        count: 0,
        source: null,
        onDelete: vi.fn(),
        onExit: vi.fn(),
      });
      expect(floatingHost?.isConnected).toBe(false);
      expect(panel.classList.contains('gv-multi-select-mode')).toBe(false);
    } finally {
      toolbar.removeFloating();
    }
  });

  it('cloaks archived rows and clicks asynchronously mounted Base UI rename items immediately', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const row = rows[0];
    const id = ids[0];
    row.classList.add('gv-conversation-archived');

    let clickedRename = false;
    let sawStealthDuringClick = false;
    let sawPendingClassDuringClick = false;
    const trigger = document.createElement('button');
    trigger.setAttribute('data-test-id', 'actions-menu-button');
    trigger.addEventListener('click', () => {
      sawStealthDuringClick =
        row.classList.contains('gv-conversation-archived-stealth') &&
        !row.classList.contains('gv-conversation-archived');
      sawPendingClassDuringClick = document.documentElement.classList.contains(
        'gv-native-rename-pending',
      );
      // Mount Base UI menu asynchronously in a microtask (before any 100ms polling tick).
      queueMicrotask(() => {
        const panel = createBaseUiMenu('base-ui-stealth-rename-menu', [
          {
            svg: true,
            label: '重新命名',
            onClick: () => {
              clickedRename = true;
              panel.parentElement?.remove();
            },
          },
        ]);
      });
    });
    row.appendChild(trigger);

    const archivedRows = new NativeArchivedRows({
      getSidebar: () => sidenav,
      isHidingArchived: () => true,
      isInFolders: (convId) => convId === `c_${id}`,
    });
    const menus = new NativeConversationMenus({
      getContext: () => ({
        sidebar: sidenav,
        storageKey: 'gvFolderData:test',
        accountIsolationEnabled: false,
        isDestroyed: false,
      }),
      onMoveToFolder: vi.fn(),
      onConfirmedDelete: vi.fn(),
    });
    const commands = { run: vi.fn().mockResolvedValue({ ok: true }) } as unknown as FolderCommands;

    try {
      const ok = await openNativeRename(
        {
          conversationId: `c_${id}`,
          title: 'Test',
          url: `https://gemini.google.com/app/${id}`,
          addedAt: 1,
        },
        { sidebar: sidenav, archivedRows, menus, commands },
      );

      expect(ok).toBe(true);
      expect(clickedRename).toBe(true);
      expect(sawStealthDuringClick).toBe(true);
      expect(sawPendingClassDuringClick).toBe(true);
      expect(row.classList.contains('gv-conversation-archived')).toBe(true);
      expect(row.classList.contains('gv-conversation-archived-stealth')).toBe(false);
      expect(document.documentElement.classList.contains('gv-native-rename-pending')).toBe(false);
    } finally {
      menus.stop();
    }
  });
});

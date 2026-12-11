import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FolderCommands } from '@/features/folder/commands/folderCommands';

import { NativeConversationMenus } from '../NativeConversationMenus';
import { createFolderDialogs } from '../folderDialogs';
import { openNativeRename } from '../gemini/nativeRename';
import { NativeArchivedRows } from '../nativeArchivedRows';
import { isOutsideFolderSelection } from '../selectionBoundaries';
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

/** Base UI marks its trigger expanded while the popup it opened is up. */
function expandOnClick(trigger: HTMLElement): void {
  trigger.addEventListener('click', () => trigger.setAttribute('aria-expanded', 'true'));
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
    expandOnClick(trigger);
    trigger.addEventListener('click', () => {
      const panel = createBaseUiMenu('base-ui-timeout-menu', [
        { icon: 'share_2', label: '共用' },
        { icon: 'push_pin', label: '釘選' },
      ]);
      panel.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        escaped = true;
        trigger.setAttribute('aria-expanded', 'false');
        panel.parentElement?.remove();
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
    expandOnClick(trigger);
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
            makeVisible(dialog);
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
      makeVisible(dialog);
      makeVisible(confirmBtn, dialog);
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
        expandOnClick(trigger);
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
                makeVisible(dialog);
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

  it('cloaks archived rows and clicks asynchronously mounted Base UI rename items immediately', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const row = rows[0];
    const id = ids[0];
    row.classList.add('gv-conversation-archived');

    let clickedRename = false;
    let sawStealthDuringClick = false;
    let sawPendingMarkDuringClick = false;
    const trigger = document.createElement('button');
    trigger.setAttribute('data-test-id', 'actions-menu-button');
    expandOnClick(trigger);
    trigger.addEventListener('click', () => {
      sawStealthDuringClick =
        row.classList.contains('gv-conversation-archived-stealth') &&
        !row.classList.contains('gv-conversation-archived');
      // Mount Base UI menu asynchronously in a microtask (before any 100ms polling tick).
      queueMicrotask(() => {
        const panel = createBaseUiMenu('base-ui-stealth-rename-menu', [
          {
            svg: true,
            label: '重新命名',
            onClick: () => {
              clickedRename = true;
              // Only the popup this row's trigger owns is hidden during the rename.
              sawPendingMarkDuringClick = panel.hasAttribute('data-gv-rename-pending');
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
      expect(sawPendingMarkDuringClick).toBe(true);
      expect(row.classList.contains('gv-conversation-archived')).toBe(true);
      expect(row.classList.contains('gv-conversation-archived-stealth')).toBe(false);
    } finally {
      menus.stop();
    }
  });
});

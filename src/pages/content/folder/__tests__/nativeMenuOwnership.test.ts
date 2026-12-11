import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FolderCommands } from '@/features/folder/commands/folderCommands';

import { NativeConversationMenus } from '../NativeConversationMenus';
import { openNativeRename } from '../gemini/nativeRename';
import { NativeArchivedRows } from '../nativeArchivedRows';
import { NativeDeleteTracker } from '../nativeDeleteTracker';
import { hasReactSidebar, isReactSidebarRow } from '../reactSidebar';
import { SelectionToolbarHost, ligatureIcon } from '../selectionToolbar';
import { mountReactGeminiSidebar } from './reactSidebarFixture';

vi.mock('@/utils/i18n', () => ({
  getTranslationSyncUnsafe: (key: string) =>
    key === 'batch_delete_match_patterns'
      ? 'delete,confirm'
      : key === 'folder_rename'
        ? 'Rename'
        : key,
}));

function makeVisible(el: HTMLElement): void {
  Object.defineProperty(el, 'offsetParent', { configurable: true, get: () => document.body });
}

/** A dialog whose buttons log `<name>:<label>` when clicked. */
function dialog(className: string, labels: string[], clicks: string[], name: string): HTMLElement {
  const el = document.createElement('div');
  if (className) el.className = className;
  el.setAttribute('role', 'dialog');
  for (const label of labels) {
    const button = document.createElement('button');
    button.textContent = label;
    makeVisible(button);
    button.addEventListener('click', () => clicks.push(`${name}:${label}`));
    el.appendChild(button);
  }
  document.body.appendChild(el);
  return el;
}

/** A Base UI popup: `div[role="menu"]` with direct `role="menuitem"` children. */
function baseUiMenu(id: string, items: Array<{ label: string; onClick: () => void }>): HTMLElement {
  const panel = document.createElement('div');
  panel.setAttribute('role', 'menu');
  panel.id = id;
  for (const spec of items) {
    const item = document.createElement('div');
    item.setAttribute('role', 'menuitem');
    item.innerHTML = `<svg viewBox="0 0 24 24"></svg><span>${spec.label}</span>`;
    makeVisible(item);
    item.addEventListener('click', spec.onClick);
    panel.appendChild(item);
  }
  document.body.appendChild(panel);
  return panel;
}

function reactTrigger(row: HTMLElement): HTMLButtonElement {
  const trigger = document.createElement('button');
  trigger.setAttribute('data-test-id', 'actions-menu-button');
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  row.appendChild(trigger);
  return trigger;
}

/** Opens `panel` as `trigger`'s popup the way Base UI marks it. */
function own(trigger: HTMLElement, panel: HTMLElement): void {
  trigger.setAttribute('aria-expanded', 'true');
  trigger.setAttribute('aria-controls', panel.id);
}

function createMenus(sidebar: HTMLElement): NativeConversationMenus {
  return new NativeConversationMenus({
    getContext: () => ({
      sidebar,
      storageKey: 'gvFolderData:test',
      accountIsolationEnabled: false,
      isDestroyed: false,
    }),
    onMoveToFolder: vi.fn(),
    onConfirmedDelete: vi.fn(),
  });
}

function mountAngularSidebar() {
  const id = 'abcdef0123456789';
  const sidenav = document.createElement('bard-sidenav');
  sidenav.innerHTML =
    `<div class="conversations-container"><gem-nav-list-item data-test-id="conversation" jslog='1;BardVeMetadataKey:[["c_${id}",null,0]]'>` +
    `<a class="mat-mdc-list-item gem-nav-list-item" href="/app/${id}"><div class="gds-label-l">Angular chat</div></a>` +
    `<gem-icon-button data-test-id="actions-menu-button"><button aria-label="More"></button></gem-icon-button>` +
    `</gem-nav-list-item></div>`;
  document.body.appendChild(sidenav);
  const row = sidenav.querySelector<HTMLElement>('gem-nav-list-item')!;
  return { sidenav, row, id };
}

describe('native menu actions stay on the row they act for', () => {
  let originalPath: string;

  beforeEach(() => {
    vi.useFakeTimers();
    originalPath = window.location.pathname + window.location.search;
    window.history.replaceState({}, '', '/u/0/app/0000000000000000');
  });

  afterEach(() => {
    document.body.replaceChildren();
    document.documentElement.classList.remove('gv-native-rename-pending');
    window.history.replaceState({}, '', originalPath);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('confirms only the Gemini dialog the Delete opened, never a Voyager or earlier dialog', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const clicks: string[] = [];
    dialog('gv-rp-panel', ['Clear', 'Delete'], clicks, 'voyager');
    dialog('gv-pm-panel', ['Delete'], clicks, 'prompt-manager').style.display = 'none';
    dialog('', ['Do not delete', 'Delete'], clicks, 'earlier');

    const trigger = reactTrigger(rows[0]);
    trigger.addEventListener('click', () => {
      const panel = baseUiMenu('menu-own', [
        {
          label: 'delete',
          onClick: () => {
            panel.remove();
            window.setTimeout(() => {
              dialog('', ['Do not delete', 'Delete'], clicks, 'gemini');
              // Voyager opens a panel of its own while Gemini's confirm is up.
              dialog('gv-rp-panel', ['Delete'], clicks, 'voyager-late');
            }, 50);
          },
        },
      ]);
      own(trigger, panel);
    });

    const menus = createMenus(sidenav);
    try {
      const pending = menus.deleteConversation(ids[0]);
      await vi.advanceTimersByTimeAsync(2000);
      expect(await pending).toBe(true);
      expect(clicks).toEqual(['gemini:Delete']);
    } finally {
      menus.stop();
    }
  });

  it('clicks nothing when only a Voyager dialog appears after Delete', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const clicks: string[] = [];
    const trigger = reactTrigger(rows[0]);
    trigger.addEventListener('click', () => {
      const panel = baseUiMenu('menu-own', [
        {
          label: 'delete',
          onClick: () => {
            panel.remove();
            dialog('gv-rp-panel', ['Cancel', 'Clear'], clicks, 'voyager');
          },
        },
      ]);
      own(trigger, panel);
    });

    const menus = createMenus(sidenav);
    try {
      const pending = menus.deleteConversation(ids[0]);
      await vi.advanceTimersByTimeAsync(5000);
      await pending;
      expect(clicks).toEqual([]);
    } finally {
      menus.stop();
    }
  });

  it("never clicks another row's open menu and binds to the popup its own trigger opens", async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 2 });
    const clicks: string[] = [];
    const other = reactTrigger(rows[1]);
    const otherPanel = baseUiMenu('menu-other', [
      { label: 'delete', onClick: () => clicks.push('other:delete') },
    ]);
    own(other, otherPanel);

    const trigger = reactTrigger(rows[0]);
    trigger.addEventListener('click', () => {
      window.setTimeout(() => {
        const panel = baseUiMenu('menu-own', [
          {
            label: 'delete',
            onClick: () => {
              clicks.push('own:delete');
              panel.remove();
              dialog('', ['Cancel', 'Delete'], clicks, 'gemini');
            },
          },
        ]);
        own(trigger, panel);
      }, 150);
    });

    const menus = createMenus(sidenav);
    try {
      const pending = menus.deleteConversation(ids[0]);
      await vi.advanceTimersByTimeAsync(2000);
      expect(await pending).toBe(true);
      expect(clicks).toEqual(['own:delete', 'gemini:Delete']);
    } finally {
      menus.stop();
    }
  });

  it('leaves a menu another row opened during the wait alone, and does not dismiss it', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 2 });
    const clicks: string[] = [];
    let otherEscaped = false;
    let otherTriggerClicks = 0;
    const trigger = reactTrigger(rows[0]);
    // Its own popup never mounts, though the trigger reports itself expanded.
    trigger.addEventListener('click', () => trigger.setAttribute('aria-expanded', 'true'));
    const other = reactTrigger(rows[1]);
    other.addEventListener('click', () => otherTriggerClicks++);

    const menus = createMenus(sidenav);
    try {
      const pending = menus.deleteConversation(ids[0]);
      await vi.advanceTimersByTimeAsync(500);
      // The user opens a different chat's menu while the delete waits for its own.
      const otherPanel = baseUiMenu('menu-other', [
        { label: 'delete', onClick: () => clicks.push('other:delete') },
      ]);
      otherPanel.addEventListener('keydown', () => (otherEscaped = true));
      own(other, otherPanel);
      await vi.advanceTimersByTimeAsync(4000);

      expect(await pending).toBe(false);
      expect(clicks).toEqual([]);
      expect(otherEscaped).toBe(false);
      expect(otherTriggerClicks).toBe(0);
      expect(otherPanel.isConnected).toBe(true);
    } finally {
      menus.stop();
    }
  });

  it("does not rename through another row's open menu", async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 2 });
    const clicks: string[] = [];
    const other = reactTrigger(rows[1]);
    own(
      other,
      baseUiMenu('menu-other', [{ label: 'Rename', onClick: () => clicks.push('other') }]),
    );
    reactTrigger(rows[0]);

    const menus = createMenus(sidenav);
    const archivedRows = new NativeArchivedRows({
      getSidebar: () => sidenav,
      isHidingArchived: () => false,
      isInFolders: () => false,
    });
    try {
      const pending = openNativeRename(
        { conversationId: `c_${ids[0]}`, title: 'x', url: `/app/${ids[0]}`, addedAt: 1 },
        { sidebar: sidenav, archivedRows, menus, commands: { run: vi.fn() } as never },
      );
      await vi.advanceTimersByTimeAsync(4000);
      expect(await pending).toBe(false);
      expect(clicks).toEqual([]);
    } finally {
      menus.stop();
    }
  });

  it('only a dialog that opened after the Delete click confirms a tracked delete', () => {
    const onConfirmedDelete = vi.fn();
    const tracker = new NativeDeleteTracker({
      getContext: () => ({
        sidebar: null,
        storageKey: 'gvFolderData',
        accountIsolationEnabled: false,
        isDestroyed: false,
      }),
      onConfirmedDelete,
    });
    const clicks: string[] = [];
    const earlier = dialog('', ['Delete'], clicks, 'earlier');
    const voyager = dialog('gv-pm-panel', ['Delete'], clicks, 'voyager');
    try {
      tracker.rememberCandidate('abcdef0123456789');
      expect(tracker.handleDialogClick(earlier.querySelector('button')!)).toBe(false);
      const later = dialog('gv-rp-panel', ['Delete'], clicks, 'voyager-late');
      expect(tracker.handleDialogClick(voyager.querySelector('button')!)).toBe(false);
      expect(tracker.handleDialogClick(later.querySelector('button')!)).toBe(false);
      const gemini = dialog('', ['Delete'], clicks, 'gemini');
      expect(tracker.handleDialogClick(gemini.querySelector('button')!)).toBe(true);
    } finally {
      tracker.stop();
    }
  });
});

describe('the Angular sidebar keeps its pre-React behaviour', () => {
  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('recognises the React sidebar only from its own rows', () => {
    const { row } = mountAngularSidebar();
    expect(isReactSidebarRow(row)).toBe(false);
    expect(hasReactSidebar()).toBe(false);
    document.body.replaceChildren();
    const { rows } = mountReactGeminiSidebar({ rows: 1 });
    expect(isReactSidebarRow(rows[0])).toBe(true);
    expect(hasReactSidebar()).toBe(true);
  });

  it('renames without the stealth cloak or the menu-flash class', async () => {
    const { sidenav, row, id } = mountAngularSidebar();
    row.classList.add('gv-conversation-archived');
    const overlay = document.createElement('div');
    overlay.className = 'cdk-overlay-container';
    document.body.appendChild(overlay);

    let sawStealth = true;
    let sawPending = true;
    let renamed = false;
    row.querySelector('button')!.addEventListener('click', () => {
      sawStealth = row.classList.contains('gv-conversation-archived-stealth');
      sawPending = document.documentElement.classList.contains('gv-native-rename-pending');
      overlay.innerHTML =
        '<div class="cdk-overlay-pane"><div class="mat-mdc-menu-panel" role="menu"><div class="mat-mdc-menu-content">' +
        '<button role="menuitem" data-test-id="rename-button"><mat-icon fonticon="edit">edit</mat-icon>Rename</button>' +
        '</div></div></div>';
      const item = overlay.querySelector<HTMLElement>('[data-test-id="rename-button"]')!;
      makeVisible(item);
      item.addEventListener('click', () => (renamed = true));
    });

    const archivedRows = new NativeArchivedRows({
      getSidebar: () => sidenav,
      isHidingArchived: () => true,
      isInFolders: () => true,
    });
    const menus = createMenus(sidenav);
    try {
      const pending = openNativeRename(
        { conversationId: `c_${id}`, title: 'x', url: `/app/${id}`, addedAt: 1 },
        {
          sidebar: sidenav,
          archivedRows,
          menus,
          commands: { run: vi.fn().mockResolvedValue({ ok: true }) } as unknown as FolderCommands,
        },
      );
      await vi.advanceTimersByTimeAsync(1000);
      expect(await pending).toBe(true);
      expect(renamed).toBe(true);
      expect(sawStealth).toBe(false);
      expect(sawPending).toBe(false);
      expect(row.classList.contains('gv-conversation-archived')).toBe(true);
    } finally {
      menus.stop();
    }
  });

  it('keeps the toolbar in the sidebar panel even when an ancestor traps fixed positioning', () => {
    const { sidenav } = mountAngularSidebar();
    sidenav.style.transform = 'translateX(0px)';
    const panel = document.createElement('div');
    panel.className = 'gv-folder-container';
    sidenav.appendChild(panel);
    const toolbar = new SelectionToolbarHost({
      host: () => panel,
      placement: 'floating',
      icon: ligatureIcon,
      portalWhenTrapped: () => hasReactSidebar(),
    });
    const indicator = toolbar.createIndicator();
    panel.appendChild(indicator);

    toolbar.render({
      active: true,
      count: 1,
      source: 'native',
      onDelete: vi.fn(),
      onExit: vi.fn(),
    });

    expect(document.querySelector('[data-multi-select-floating-host]')).toBeNull();
    expect(panel.classList.contains('gv-multi-select-mode')).toBe(true);
    expect(indicator.style.zIndex).toBe('9999');
  });
});

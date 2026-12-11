import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NativeConversationMenus } from '../NativeConversationMenus';
import { openNativeRename } from '../gemini/nativeRename';
import { NativeArchivedRows } from '../nativeArchivedRows';
import { NativeDeleteTracker } from '../nativeDeleteTracker';
import { mountReactGeminiSidebar } from './reactSidebarFixture';

vi.mock('@/utils/i18n', () => ({
  getTranslationSyncUnsafe: (key: string) =>
    key === 'batch_delete_match_patterns'
      ? 'delete,confirm'
      : key === 'folder_rename'
        ? 'Rename'
        : key,
}));

/** React's rename/delete act only on what is proven; Angular behaves as main did. */

function makeVisible(el: HTMLElement): void {
  Object.defineProperty(el, 'offsetParent', { configurable: true, get: () => document.body });
}

function dialog(labels: string[], clicks: string[], name: string, testIds: string[] = []) {
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog');
  makeVisible(el);
  labels.forEach((label, index) => {
    const button = document.createElement('button');
    button.textContent = label;
    if (testIds[index]) button.setAttribute('data-test-id', testIds[index]);
    makeVisible(button);
    button.addEventListener('click', () => clicks.push(`${name}:${label}`));
    el.appendChild(button);
  });
  document.body.appendChild(el);
  return el;
}

function baseUiMenu(id: string, items: Array<{ label: string; onClick: () => void }>) {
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

/** A React ⋮ that opens `items` as its own popup, marked expanded the way Base UI does. */
function reactTrigger(
  row: HTMLElement,
  items?: () => Array<{ label: string; onClick: () => void }>,
) {
  const trigger = document.createElement('button');
  trigger.setAttribute('data-test-id', 'actions-menu-button');
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  row.appendChild(trigger);
  if (items) {
    trigger.addEventListener('click', () => {
      const panel = baseUiMenu(`menu-${Math.random().toString(16).slice(2)}`, items());
      trigger.setAttribute('aria-expanded', 'true');
      trigger.setAttribute('aria-controls', panel.id);
    });
  }
  return trigger;
}

function createMenus(sidebar: HTMLElement | null) {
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

/** Deletes `ids[0]` whose Delete item runs `onDelete`; resolves the outcome after `ms`. */
async function deleteWith(onDelete: () => void, ms = 5000) {
  const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
  reactTrigger(rows[0], () => [{ label: 'delete', onClick: onDelete }]);
  const menus = createMenus(sidenav);
  try {
    const pending = menus.deleteConversation(ids[0]);
    await vi.advanceTimersByTimeAsync(ms);
    return await pending;
  } finally {
    menus.stop();
  }
}

describe('React rename/delete act only on proven controls', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('presses nothing and fails when the new dialog has no proven confirm', async () => {
    const clicks: string[] = [];
    const ok = await deleteWith(() => dialog(['Cancel', 'Remove forever'], clicks, 'gemini'));
    expect(ok).toBe(false);
    expect(clicks).toEqual([]);
  });

  it('presses a confirm proven by its test id inside the new dialog', async () => {
    const clicks: string[] = [];
    const ok = await deleteWith(() =>
      dialog(['Cancel', 'Löschen'], clicks, 'gemini', ['cancel-button', 'confirm-button']),
    );
    expect(ok).toBe(true);
    expect(clicks).toEqual(['gemini:Löschen']);
  });

  it('presses nothing when two dialogs open after the Delete', async () => {
    const clicks: string[] = [];
    const ok = await deleteWith(() => {
      dialog(['Cancel', 'Delete'], clicks, 'first');
      dialog(['Cancel', 'Delete'], clicks, 'second');
    });
    expect(ok).toBe(false);
    expect(clicks).toEqual([]);
  });

  it('accepts a pre-mounted dialog that Gemini reveals after the Delete', async () => {
    const clicks: string[] = [];
    const hidden = dialog(['Cancel', 'Delete'], clicks, 'revealed');
    Object.defineProperty(hidden, 'offsetParent', { configurable: true, get: () => null });
    const ok = await deleteWith(() => makeVisible(hidden));
    expect(ok).toBe(true);
    expect(clicks).toEqual(['revealed:Delete']);
  });

  it('never accepts a popup its trigger names while the trigger is not expanded', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const clicks: string[] = [];
    const trigger = reactTrigger(rows[0]);
    trigger.addEventListener('click', () => {
      baseUiMenu('menu-named', [{ label: 'delete', onClick: () => clicks.push('named') }]);
      trigger.setAttribute('aria-controls', 'menu-named');
    });
    const menus = createMenus(sidenav);
    try {
      const pending = menus.deleteConversation(ids[0]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await pending).toBe(false);
      expect(clicks).toEqual([]);
    } finally {
      menus.stop();
    }
  });

  it('never accepts the sole new menu when the trigger does not report itself expanded', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const clicks: string[] = [];
    const trigger = reactTrigger(rows[0]);
    trigger.removeAttribute('aria-expanded');
    trigger.addEventListener('click', () => {
      baseUiMenu('menu-sole', [{ label: 'delete', onClick: () => clicks.push('sole') }]);
    });
    const menus = createMenus(sidenav);
    try {
      const pending = menus.deleteConversation(ids[0]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await pending).toBe(false);
      expect(clicks).toEqual([]);
    } finally {
      menus.stop();
    }
  });

  it('tracks only the dialog bound to the armed delete, by its proven confirm', () => {
    const tracker = new NativeDeleteTracker({
      getContext: () => ({
        sidebar: null,
        storageKey: 'gvFolderData',
        accountIsolationEnabled: false,
        isDestroyed: false,
      }),
      onConfirmedDelete: vi.fn(),
    });
    const clicks: string[] = [];
    try {
      tracker.rememberCandidate('abcdef0123456789');
      const first = dialog(['Do not delete', 'Delete'], clicks, 'first');
      const [negation, confirm] = Array.from(first.querySelectorAll('button'));
      expect(tracker.handleDialogClick(negation)).toBe(false);
      const later = dialog(['Delete'], clicks, 'later');
      expect(tracker.handleDialogClick(later.querySelector('button')!)).toBe(false);
      expect(tracker.handleDialogClick(confirm)).toBe(true);

      tracker.rememberCandidate('abcdef0123456789');
      const a = dialog(['Delete'], clicks, 'a');
      dialog(['Delete'], clicks, 'b');
      expect(tracker.handleDialogClick(a.querySelector('button')!)).toBe(false);
    } finally {
      tracker.stop();
    }
  });

  it('hides only the popup its own trigger owns during rename', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 2 });
    const other = baseUiMenu('menu-other', [{ label: 'Rename', onClick: () => {} }]);
    let markedDuringClick = false;
    let panel: HTMLElement | null = null;
    const trigger = reactTrigger(rows[0]);
    trigger.addEventListener('click', () => {
      panel = baseUiMenu('menu-own', [
        {
          label: 'Rename',
          onClick: () => {
            markedDuringClick = panel!.hasAttribute('data-gv-rename-pending');
            panel!.remove();
          },
        },
      ]);
      trigger.setAttribute('aria-expanded', 'true');
      trigger.setAttribute('aria-controls', 'menu-own');
    });
    const menus = createMenus(sidenav);
    const archivedRows = new NativeArchivedRows({
      getSidebar: () => sidenav,
      isHidingArchived: () => false,
      isInFolders: () => false,
    });
    try {
      const pending = openNativeRename(
        { conversationId: `c_${ids[0]}`, title: 'x', url: `/app/${ids[0]}`, addedAt: 1 },
        {
          sidebar: sidenav,
          archivedRows,
          menus,
          commands: { run: vi.fn().mockResolvedValue({}) } as never,
        },
      );
      await vi.advanceTimersByTimeAsync(1000);
      expect(await pending).toBe(true);
      expect(markedDuringClick).toBe(true);
      expect(other.hasAttribute('data-gv-rename-pending')).toBe(false);
      expect(document.documentElement.className).not.toContain('rename');
    } finally {
      menus.stop();
    }
  });

  it('keeps a React row revealed until its last reveal ends, even across a refresh', () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const row = rows[0];
    const archivedRows = new NativeArchivedRows({
      getSidebar: () => sidenav,
      isHidingArchived: () => true,
      isInFolders: (id) => id === `c_${ids[0]}`,
    });
    archivedRows.applyAll(rows);
    expect(row.classList.contains('gv-conversation-archived')).toBe(true);

    const endFirst = archivedRows.reveal(row);
    const endSecond = archivedRows.reveal(row);
    endFirst();
    endFirst();
    archivedRows.applyAll(rows);
    expect(row.classList.contains('gv-conversation-archived')).toBe(false);
    endSecond();
    expect(row.classList.contains('gv-conversation-archived')).toBe(true);
  });

  it('drops a deferred hide on teardown', async () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ rows: 1 });
    const menu = baseUiMenu('menu-open', [{ label: 'Share', onClick: () => {} }]);
    const archivedRows = new NativeArchivedRows({
      getSidebar: () => sidenav,
      isHidingArchived: () => true,
      isInFolders: (id) => id === `c_${ids[0]}`,
    });
    archivedRows.applyAll(rows);
    expect(rows[0].classList.contains('gv-conversation-archived')).toBe(false);
    archivedRows.stop();
    menu.remove();
    await vi.advanceTimersByTimeAsync(1000);
    expect(rows[0].classList.contains('gv-conversation-archived')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('Angular rename/delete behave as main did', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function mountAngular() {
    const id = 'abcdef0123456789';
    const sidenav = document.createElement('bard-sidenav');
    sidenav.innerHTML =
      `<gem-nav-list-item data-test-id="conversation" jslog='1;BardVeMetadataKey:[["c_${id}",null,0]]'>` +
      `<a class="mat-mdc-list-item gem-nav-list-item" href="/app/${id}">Chat</a>` +
      `<gem-icon-button data-test-id="actions-menu-button"><button></button></gem-icon-button>` +
      `</gem-nav-list-item>`;
    const overlay = document.createElement('div');
    overlay.className = 'cdk-overlay-container';
    const backdrop = document.createElement('div');
    backdrop.className = 'cdk-overlay-backdrop';
    overlay.appendChild(backdrop);
    document.body.append(sidenav, overlay);
    let backdropClicks = 0;
    backdrop.addEventListener('click', () => backdropClicks++);
    return { sidenav, id, overlay, backdropClicks: () => backdropClicks };
  }

  it('closes the menu through the CDK backdrop when Delete never shows', async () => {
    const { sidenav, id, backdropClicks } = mountAngular();
    const menus = createMenus(sidenav);
    try {
      const pending = menus.deleteConversation(id);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await pending).toBe(false);
      expect(backdropClicks()).toBe(1);
    } finally {
      menus.stop();
    }
  });

  it('finds Rename by its icon text and leaves the menu alone on a rename timeout', async () => {
    const { sidenav, id, overlay, backdropClicks } = mountAngular();
    const menus = createMenus(sidenav);
    const archivedRows = new NativeArchivedRows({
      getSidebar: () => sidenav,
      isHidingArchived: () => false,
      isInFolders: () => false,
    });
    const rename = () =>
      openNativeRename(
        { conversationId: `c_${id}`, title: 'x', url: `/app/${id}`, addedAt: 1 },
        {
          sidebar: sidenav,
          archivedRows,
          menus,
          commands: { run: vi.fn().mockResolvedValue({}) } as never,
        },
      );
    try {
      const timedOut = rename();
      await vi.advanceTimersByTimeAsync(5000);
      expect(await timedOut).toBe(false);
      expect(backdropClicks()).toBe(0);

      const pane = document.createElement('div');
      pane.innerHTML = '<button role="menuitem"><mat-icon>edit</mat-icon>Rename</button>';
      overlay.appendChild(pane);
      const item = pane.querySelector('button')!;
      makeVisible(item);
      let renamed = false;
      item.addEventListener('click', () => (renamed = true));
      const found = rename();
      await vi.advanceTimersByTimeAsync(1000);
      expect(await found).toBe(true);
      expect(renamed).toBe(true);
    } finally {
      menus.stop();
    }
  });
});

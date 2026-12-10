import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import geminiSite from '@/features/plugins/catalog/sites/gemini/site.json';
import { readFoldersSection } from '@/features/plugins/sites/sections/foldersData';
import { folderProbes, runProbes } from '@/features/plugins/verbs/siteCheck/probes';

import {
  getConversationMenuContext,
  injectConversationMenuMoveToFolderButton,
} from '../../export/conversationMenuInjection';
import { NativeConversationMenus } from '../NativeConversationMenus';
import { bindNativeConversationRow, type NativeRowSelection } from '../nativeConversationDrag';
import { extractConversationId, extractNativeConversationId } from '../nativeConversationIds';
import { extractNativeConversationTitle } from '../nativeConversationTitles';
import {
  getNativeConversationElements,
  isConversationInDOM,
  readNativeConversationInfo,
} from '../nativeSidebarDom';
import { findSidebar, findSidebarMount, isSidebarOpen } from '../sidebarMountDom';
import { createSidebarRuntimeHarness } from './sidebarRuntimeHarness';

vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}) },
    },
  },
}));
vi.mock('@/utils/i18n', () => ({
  getTranslationSyncUnsafe: (key: string) => key,
}));

function setOffsetWidth(el: HTMLElement, width: number): void {
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: width });
}

function mountNewNavSidebar(
  conversations: Array<{ id: string; title: string; href?: string }> = [
    { id: 'abcdef1234567890', title: 'First Nav Chat' },
    { id: '1234567890abcdef', title: 'Second Nav Chat', href: '/app/1234567890abcdef' },
  ],
  width = 280,
) {
  // Row ancestry from a real pick in #1113: the rows sit in plain divs; a <nav> is assumed further up.
  const hidden = document.createElement('div');
  hidden.setAttribute('aria-hidden', 'false');
  const outer = document.createElement('div');
  outer.className = 'x9f619 xng3xce xc342km x1a2a7pz x1t3mt7q x43nm81 x10o0m1q x16fucec';
  const mid = document.createElement('div');
  mid.className = 'x9f619 xeuugli xng3xce xc342km x1a2a7pz x78zum5 xdt5ytf';
  const inner = document.createElement('div');
  inner.className = 'x9f619 xeuugli xng3xce xc342km x1a2a7pz xjp7ctv';
  const nav = document.createElement('nav');
  nav.className = 'x9f619 xeuugli xng3xce xc342km x1a2a7pz x78zum5 xdt5ytf x2lah0s';
  setOffsetWidth(nav, width);

  const rows: HTMLElement[] = [];
  for (const conv of conversations) {
    const row = document.createElement('div');
    row.className = 'x9f619 xeuugli x1n2onr6 xng3xce xc342km x1a2a7pz x78zum5 x6s0dn4';
    row.setAttribute('data-test-id', 'conversation');

    const link = document.createElement('a');
    link.className = 'x9f619 xeuugli x1n2onr6 x16tdsg8 x47umbl xh8yej3 x1a2a7pz xxcqes6';
    link.setAttribute('data-conversation-id', conv.id);
    link.setAttribute('data-base-ui-tooltip-trigger', '');
    link.setAttribute('data-ve-uid', '1');
    if (conv.href) link.setAttribute('href', conv.href);

    const wrapper = document.createElement('span');
    wrapper.className = 'x9f619 xeuugli xng3xce xc342km xh8yej3 x5yr21d x1a2a7pz x78zum5';
    const titleSpan = document.createElement('span');
    titleSpan.setAttribute('data-test-id', 'conversation-title');
    titleSpan.textContent = conv.title;

    wrapper.appendChild(titleSpan);
    link.appendChild(wrapper);
    row.appendChild(link);
    inner.appendChild(row);
    rows.push(row);
  }

  mid.appendChild(inner);
  outer.appendChild(mid);
  hidden.appendChild(outer);
  nav.appendChild(hidden);
  document.body.appendChild(nav);

  return { outer, nav, list: inner, rows };
}

function createConversationMenuPanel(): HTMLElement {
  const menu = document.createElement('gem-menu');
  menu.id = 'nav-conv-menu';
  for (const [testId, icon] of [
    ['pin-button', 'push_pin'],
    ['rename-button', 'edit'],
    ['delete-button', 'delete'],
  ]) {
    const item = document.createElement('gem-menu-item');
    item.setAttribute('data-test-id', testId);
    item.innerHTML = `<mat-icon fonticon="${icon}">${icon}</mat-icon><span class="label">${testId}</span>`;
    menu.appendChild(item);
  }
  document.body.appendChild(menu);
  return menu;
}

describe('Gemini new <nav> sidebar support', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("finds the <nav> sidebar, anchors above the rows' list, and detects open state", () => {
    const { nav, list } = mountNewNavSidebar();

    expect(findSidebar()).toBe(nav);
    const mount = findSidebarMount('above-recents');
    expect(mount?.sidebar).toBe(nav);
    expect(mount?.anchor).toBe(list);
    expect(mount?.source).toBe('derived');
    expect(isSidebarOpen()).toBe(true);

    setOffsetWidth(nav, 60);
    expect(isSidebarOpen()).toBe(false);
  });

  it('mounts FolderSidebarRuntime into <nav> without degrading to floating fallback', async () => {
    const { list } = mountNewNavSidebar();
    const harness = createSidebarRuntimeHarness();

    try {
      await harness.runtime.start('sidebar');
      expect(harness.runtime.panel).not.toBeNull();
      expect(harness.runtime.panel?.parentElement).toBe(list.parentElement);
      expect(harness.runtime.panel?.nextElementSibling).toBe(list);
      expect(harness.runtime.panel?.style.display).toBe('');

      await vi.advanceTimersByTimeAsync(10_000);
      expect(harness.floating.open).not.toHaveBeenCalled();
      expect(harness.runtime.isFallbackActive).toBe(false);
    } finally {
      harness.runtime.stop();
    }
  });

  it('preserves legacy [data-test-id="overflow-container"] priority, supports <nav> inside <main>, and rejects <nav> inside [role="main"]', () => {
    const roleMain = document.createElement('div');
    roleMain.setAttribute('role', 'main');
    const foreignNav = document.createElement('nav');
    foreignNav.innerHTML =
      '<div data-test-id="conversation"><a data-conversation-id="deadbeef12345678">Foreign</a></div>';
    roleMain.appendChild(foreignNav);
    document.body.appendChild(roleMain);

    expect(findSidebar()).toBeNull();
    expect(findSidebarMount('above-recents')).toBeNull();

    const mainWrapper = document.createElement('main');
    const outerNav = document.createElement('nav');
    const innerNav = document.createElement('nav');
    const mainRow = document.createElement('div');
    mainRow.setAttribute('data-test-id', 'conversation');
    mainRow.innerHTML = '<a data-conversation-id="cafebabe12345678">In Main</a>';
    innerNav.appendChild(mainRow);
    outerNav.appendChild(innerNav);
    mainWrapper.appendChild(outerNav);
    document.body.appendChild(mainWrapper);

    expect(findSidebar()).toBe(innerNav);
    // One row cannot prove where the list is; the panel stays floating.
    expect(findSidebarMount('above-recents')).toBeNull();
    mainWrapper.remove();

    const legacyNav = document.createElement('nav');
    const overflow = document.createElement('div');
    overflow.setAttribute('data-test-id', 'overflow-container');
    const recents = document.createElement('expandable-section');
    recents.setAttribute('data-test-id', 'chats-expandable-section');
    const row = document.createElement('div');
    row.setAttribute('data-test-id', 'conversation');
    row.innerHTML = '<a href="/app/1111222233334444">Legacy</a>';
    recents.appendChild(row);
    overflow.appendChild(recents);
    legacyNav.appendChild(overflow);
    document.body.appendChild(legacyNav);

    expect(findSidebar()).toBe(overflow);
    expect(findSidebarMount('above-recents')?.anchor).toBe(recents);
  });

  it('reads conversation IDs, titles, DOM presence, and drag binding from data-conversation-id rows', () => {
    const { nav, rows } = mountNewNavSidebar([
      { id: 'c_abcdef1234567890', title: 'Prefixed Chat' },
      { id: '1234567890abcdef', title: 'Bare Chat' },
    ]);

    expect(getNativeConversationElements(nav)).toEqual(rows);
    expect(extractConversationId(rows[0])).toBe('c_abcdef1234567890');
    expect(extractConversationId(rows[1])).toBe('c_1234567890abcdef');
    expect(extractNativeConversationId(rows[0])).toBe('abcdef1234567890');
    expect(extractNativeConversationTitle(rows[0])).toBe('Prefixed Chat');
    expect(readNativeConversationInfo(rows[0], true)).toEqual({
      id: 'abcdef1234567890',
      title: 'Prefixed Chat',
      url: 'https://gemini.google.com/app/abcdef1234567890',
    });
    expect(isConversationInDOM(nav, 'abcdef1234567890')).toBe(true);
    expect(isConversationInDOM(nav, '0000000000000000')).toBe(false);

    const selection: NativeRowSelection = {
      longPressMs: 500,
      schedule: () => 1,
      clearTimer: () => {},
      isBatchDeleting: () => false,
      isMultiSelectMode: () => false,
      isSelected: () => false,
      selectedIds: () => ['c_abcdef1234567890'],
      enterMultiSelect: () => {},
      toggle: () => {},
      selectOnly: vi.fn(),
      refresh: vi.fn(),
      endDrag: vi.fn(),
      accountIsolationEnabled: () => true,
      findConversationElement: () => rows[0],
      setDragImage: vi.fn(),
    };
    const release = bindNativeConversationRow(rows[0], () => selection);
    expect(release).not.toBeNull();
    expect(rows[0].draggable).toBe(true);

    const setData = vi.fn();
    const dragStart = new Event('dragstart', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(dragStart, 'dataTransfer', {
      value: { effectAllowed: '', setData },
    });
    rows[0].dispatchEvent(dragStart);
    expect(dragStart.defaultPrevented).toBe(false);
    expect(setData).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(setData.mock.calls[0][1] as string);
    expect(payload).toMatchObject({
      type: 'conversation',
      conversationId: 'c_abcdef1234567890',
      title: 'Prefixed Chat',
    });
    release?.();
  });

  it('detects sidebar menu triggers inside <nav> and injects Move to folder', () => {
    const { nav, rows } = mountNewNavSidebar([
      { id: 'facefacefaceface', title: 'Menu Target Chat' },
    ]);
    const trigger = document.createElement('button');
    trigger.setAttribute('data-test-id', 'actions-menu-button');
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', 'nav-conv-menu');
    rows[0].appendChild(trigger);

    const panel = createConversationMenuPanel();
    expect(getConversationMenuContext(panel)).toEqual({
      menuType: 'sidebar',
      trigger,
    });

    const onMoveToFolder = vi.fn();
    const menus = new NativeConversationMenus({
      getContext: () => ({
        sidebar: nav,
        storageKey: 'gvFolderData:test',
        accountIsolationEnabled: true,
        isDestroyed: false,
      }),
      onMoveToFolder,
      onConfirmedDelete: vi.fn(),
    });
    try {
      menus.startTracking();
      menus.observePanels();
      vi.advanceTimersByTime(100);

      const injected = panel.querySelector<HTMLElement>('.gv-move-to-folder-btn');
      expect(injected).not.toBeNull();
      injected!.click();

      expect(onMoveToFolder).toHaveBeenCalledWith(
        {
          id: 'facefacefaceface',
          title: 'Menu Target Chat',
          url: 'https://gemini.google.com/app/facefacefaceface',
        },
        trigger,
      );
    } finally {
      menus.stop();
    }

    // Standalone helper check
    const secondPanel = createConversationMenuPanel();
    const btn = injectConversationMenuMoveToFolderButton(secondPanel, {
      label: 'Move to folder',
      tooltip: 'Move to folder',
      onClick: vi.fn(),
    });
    expect(btn).not.toBeNull();
  });

  it('matches site-check folder probes on the new <nav> sidebar', () => {
    mountNewNavSidebar();
    const parsed = readFoldersSection(geminiSite.folders, (selector) => {
      document.querySelector(selector);
      return true;
    });
    expect(parsed.issues).toEqual([]);
    expect(parsed.folders).toBeDefined();

    const results = runProbes(folderProbes(parsed.folders!, 'voyager.gemini-folders'), {
      doc: document,
      conversation: false,
    });
    const byName = new Map(results.map((r) => [r.name, r.count]));
    expect(byName.get('folders.sidebar')).toBe(1);
    expect(byName.get('folders.rows.row')).toBe(2);
    expect(byName.get('folders.rows.link')).toBe(2);
    expect(byName.get('folders.mount.above-recents[2].find')).toBe(2);
  });

  it('injects Move to folder into Base UI <div role="menu"> with <div role="menuitem"> items', () => {
    const { nav, rows } = mountNewNavSidebar([
      { id: 'feedface12345678', title: 'Base UI Menu Chat' },
    ]);

    const trigger = document.createElement('button');
    trigger.setAttribute('data-test-id', 'actions-menu-button');
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'true');
    rows[0].appendChild(trigger);

    const onMoveToFolder = vi.fn();
    const menus = new NativeConversationMenus({
      getContext: () => ({
        sidebar: nav,
        storageKey: 'gvFolderData:test',
        accountIsolationEnabled: true,
        isDestroyed: false,
      }),
      onMoveToFolder,
      onConfirmedDelete: vi.fn(),
    });
    try {
      menus.startTracking();
      menus.observePanels();

      trigger.click();

      const wrapper = document.createElement('div');
      wrapper.setAttribute('role', 'presentation');
      const panel = document.createElement('div');
      panel.setAttribute('role', 'menu');
      panel.id = '_r_aj_';
      panel.innerHTML =
        '<div role="menuitem" id="base-ui-_r_am_" data-ve-uid="abc"><div><div><span aria-hidden="true">share_2</span></div><div><span>Share</span></div></div></div>' +
        '<div role="menuitem" id="base-ui-_r_an_" data-ve-uid="def"><div><div><span aria-hidden="true">push_pin</span></div><div><span>Pin</span></div></div></div>';
      wrapper.appendChild(panel);
      document.body.appendChild(wrapper);

      vi.advanceTimersByTime(100);

      const injected = panel.querySelector<HTMLElement>('.gv-move-to-folder-btn');
      expect(injected).not.toBeNull();
      expect(injected?.getAttribute('id')).toBeNull();
      expect(injected?.getAttribute('data-ve-uid')).toBeNull();
      const iconSpan = injected?.querySelector<HTMLElement>('span[aria-hidden="true"]');
      expect(iconSpan?.textContent).toBe('folder_open');
      expect(iconSpan?.style.fontFamily).toContain('Google Symbols');
      expect(injected?.textContent).toBe('folder_openconversation_move_to_folder');

      const escapes: EventTarget[] = [];
      const recordEscape = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && event.target) escapes.push(event.target);
      };
      document.addEventListener('keydown', recordEscape);
      injected!.click();
      document.removeEventListener('keydown', recordEscape);
      // Closed from inside the menu, as a keyboard user would; React keeps its node.
      expect(escapes).toEqual([panel]);
      expect(panel.isConnected).toBe(true);
      expect(onMoveToFolder).toHaveBeenCalledWith(
        {
          id: 'feedface12345678',
          title: 'Base UI Menu Chat',
          url: 'https://gemini.google.com/app/feedface12345678',
        },
        trigger,
      );
    } finally {
      menus.stop();
    }
  });

  it('keeps Angular menus on the share-item rule even right after a ⋮ click', () => {
    const { nav, rows } = mountNewNavSidebar([{ id: 'abcabcabcabcabca', title: 'Angular' }]);
    const trigger = document.createElement('button');
    trigger.setAttribute('data-test-id', 'actions-menu-button');
    rows[0].appendChild(trigger);

    const panel = document.createElement('div');
    panel.className = 'mat-mdc-menu-panel';
    panel.setAttribute('role', 'menu');
    panel.innerHTML =
      '<div class="mat-mdc-menu-content">' +
      '<button class="mat-mdc-menu-item" role="menuitem"><mat-icon fonticon="edit"></mat-icon><span>Rename</span></button>' +
      '</div>';
    document.body.appendChild(panel);

    expect(getConversationMenuContext(panel, trigger)).toBeNull();

    const menus = new NativeConversationMenus({
      getContext: () => ({
        sidebar: nav,
        storageKey: 'gvFolderData:test',
        accountIsolationEnabled: true,
        isDestroyed: false,
      }),
      onMoveToFolder: vi.fn(),
      onConfirmedDelete: vi.fn(),
    });
    try {
      menus.startTracking();
      menus.observePanels();
      trigger.click();
      vi.advanceTimersByTime(1000);
      expect(panel.querySelector('.gv-move-to-folder-btn')).toBeNull();
    } finally {
      menus.stop();
    }
  });

  it('files a row by data-conversation-id only when the value is a hex id', () => {
    const { rows } = mountNewNavSidebar([
      { id: 'c_0123abcd', title: 'Prefixed' },
      { id: 'not-a-conversation', title: 'Other' },
    ]);
    expect(extractConversationId(rows[0])).toBe('c_0123abcd');
    expect(extractConversationId(rows[1])).toBe('');
  });
});

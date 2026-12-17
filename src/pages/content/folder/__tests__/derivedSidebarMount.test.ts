import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getConversationMenuContext } from '../../export/conversationMenuInjection';
import { readDerivedSidebarMount } from '../derivedSidebarMount';
import { extractConversationId } from '../nativeConversationIds';
import { findSidebar, findSidebarMount } from '../sidebarMountDom';
import { mountReactGeminiSidebar } from './reactSidebarFixture';
import { createSidebarRuntimeHarness, mountSidebar, setLayout } from './sidebarRuntimeHarness';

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

describe('folders in Gemini rebuilt sidebar (#1113)', () => {
  let harness: ReturnType<typeof createSidebarRuntimeHarness>;
  beforeEach(() => {
    vi.useFakeTimers();
    harness = createSidebarRuntimeHarness();
  });
  afterEach(() => {
    harness.runtime.stop();
    document.body.innerHTML = '';
    document.body.className = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('mounts the folders inline just above the derived conversation list', async () => {
    const { sidenav, list } = mountReactGeminiSidebar();
    expect(findSidebar()).toBe(sidenav);
    const mount = findSidebarMount('above-recents');
    expect(mount?.source).toBe('derived');
    expect(mount?.sidebar).toBe(sidenav);
    expect(mount?.anchor).toBe(list);

    await harness.runtime.start('sidebar');
    const panel = harness.runtime.panel!;
    expect(panel.nextElementSibling).toBe(list);
    expect(panel.parentElement).toBe(list.parentElement);
    expect(harness.runtime.mountStatus).toBe('inline-derived');
    await vi.advanceTimersByTimeAsync(14_000);
    expect(harness.floating.open).not.toHaveBeenCalled();
    expect(panel.nextElementSibling).toBe(list);
  });

  it('moves the panel back above the list when Gemini rebuilds it', async () => {
    const { list } = mountReactGeminiSidebar();
    await harness.runtime.start('sidebar');
    const panel = harness.runtime.panel!;
    list.parentElement!.insertBefore(list, panel);
    await vi.advanceTimersByTimeAsync(2100);
    expect(panel.nextElementSibling).toBe(list);
  });

  it.each([
    ['rows outside the sidenav', { rowsOutsideSidenav: true }, 'rows-outside-sidenav'],
    ['a single row', { rows: 1 }, 'single-row'],
    ['an invisible list', { laidOut: false }, 'no-rows'],
    ['rows straight in the sidenav', { rowsInSidenav: true }, 'list-is-sidenav'],
  ] as const)('keeps the floating panel for %s', async (_name, options, reason) => {
    mountReactGeminiSidebar(options);
    expect(readDerivedSidebarMount().reason).toBe(reason);
    expect(findSidebarMount('above-recents')).toBeNull();
    const started = harness.runtime.start('sidebar');
    await vi.advanceTimersByTimeAsync(20_000);
    await started;
    expect(harness.runtime.panel).toBeNull();
    expect(harness.floating.open).toHaveBeenCalled();
    expect(harness.runtime.mountStatus).toBe('floating');
    expect(document.querySelector('.gv-folder-container')).toBeNull();
  });

  it('refuses rows outside the sidenav even when the sidenav has its own list', () => {
    mountReactGeminiSidebar();
    const stray = document.createElement('div');
    stray.dataset.testId = 'conversation';
    setLayout(stray, 200, 40);
    document.querySelector('.chat-area')!.append(stray);
    expect(readDerivedSidebarMount().reason).toBe('rows-outside-sidenav');
    expect(findSidebarMount('above-recents')).toBeNull();
  });

  it('keeps a list that is laid out but has a hidden box out', () => {
    const { list } = mountReactGeminiSidebar();
    setLayout(list, 0, 0);
    expect(readDerivedSidebarMount().reason).toBe('list-hidden');
  });

  it('lets the Angular overflow container win over a derivable list', async () => {
    const { recentsSection, sidebar } = mountSidebar(3);
    const react = mountReactGeminiSidebar();
    expect(readDerivedSidebarMount().reason).toBe('overflow-present');
    const mount = findSidebarMount('above-recents');
    expect(mount?.source).toBe('overflow');
    expect(mount?.anchor).toBe(recentsSection);
    expect(findSidebar()).toBe(sidebar);
    await harness.runtime.start('sidebar');
    expect(harness.runtime.panel?.nextElementSibling).toBe(recentsSection);
    expect(harness.runtime.mountStatus).toBe('inline-overflow');
    expect(react.list.previousElementSibling?.classList.contains('gv-folder-container')).toBe(
      false,
    );
  });

  it('keeps an Angular page whose anchor is missing on the floating fallback', () => {
    const { recentsSection } = mountSidebar(0);
    recentsSection.remove();
    mountReactGeminiSidebar();
    expect(findSidebarMount('above-recents')).toBeNull();
  });

  it('never mounts into a pane kept out of reach while the sidebar is open', () => {
    const { appRoot } = mountReactGeminiSidebar();
    appRoot.querySelector('[aria-hidden="false"]')!.setAttribute('aria-hidden', 'true');
    const read = readDerivedSidebarMount();
    expect(read.reason).toBe('list-hidden');
    expect(read.mount).toBeNull();
  });

  function mountNativeDialog(
    options: {
      tag?: string;
      role?: string | null;
      ariaModal?: string | null;
      open?: boolean;
      className?: string;
      visible?: boolean;
      laidOut?: boolean;
      parent?: HTMLElement;
    } = {},
  ): HTMLElement {
    const {
      tag = 'div',
      role = 'dialog',
      ariaModal = 'true',
      open = tag === 'dialog',
      className = '',
      visible = true,
      laidOut = true,
      parent = document.body,
    } = options;
    const modal = document.createElement(tag);
    if (className) modal.className = className;
    if (role !== null) modal.setAttribute('role', role);
    if (ariaModal !== null) modal.setAttribute('aria-modal', ariaModal);
    if (tag === 'dialog' && open) modal.setAttribute('open', '');
    modal.style.position = 'fixed';
    if (!visible) modal.style.display = 'none';
    if (laidOut) setLayout(modal, 560, 240);
    parent.appendChild(modal);
    return modal;
  }

  it('keeps the inline mount when a Gemini Base UI modal marks bard-sidenav aria-hidden and inert', async () => {
    const { sidenav, list } = mountReactGeminiSidebar();
    await harness.runtime.start('sidebar');
    const panel = harness.runtime.panel!;
    expect(harness.runtime.mountStatus).toBe('inline-derived');

    sidenav.setAttribute('aria-hidden', 'true');
    sidenav.setAttribute('inert', '');
    mountNativeDialog();

    const read = readDerivedSidebarMount();
    expect(read.reason).toBeNull();
    expect(read.mount).toEqual({ sidebar: sidenav, anchor: list });

    await vi.advanceTimersByTimeAsync(14_000);
    expect(harness.floating.open).not.toHaveBeenCalled();
    expect(harness.runtime.isFallbackActive).toBe(false);
    expect(harness.runtime.mountStatus).toBe('inline-derived');
    expect(panel.isConnected).toBe(true);
    expect(panel.style.display).toBe('');
  });

  it('keeps the inline mount when an Angular Material dialog (aria-modal="false") marks #app-root aria-hidden', async () => {
    const { appRoot, sidenav, list } = mountReactGeminiSidebar();
    document.body.classList.add('gv-theme-active');
    await harness.runtime.start('sidebar');
    expect(harness.runtime.mountStatus).toBe('inline-derived');

    appRoot.setAttribute('aria-hidden', 'true');
    const overlay = document.createElement('div');
    overlay.className = 'cdk-overlay-container';
    document.body.appendChild(overlay);
    mountNativeDialog({
      tag: 'mat-dialog-container',
      role: 'dialog',
      ariaModal: 'false',
      className: 'mat-mdc-dialog-container',
      parent: overlay,
    });

    const read = readDerivedSidebarMount();
    expect(read.reason).toBeNull();
    expect(read.mount).toEqual({ sidebar: sidenav, anchor: list });

    await vi.advanceTimersByTimeAsync(14_000);
    expect(harness.floating.open).not.toHaveBeenCalled();
    expect(harness.runtime.isFallbackActive).toBe(false);
    expect(harness.runtime.mountStatus).toBe('inline-derived');
  });

  it('keeps the inline mount when an open native <dialog open> inerts an ancestor of bard-sidenav', () => {
    const { appRoot, sidenav, list } = mountReactGeminiSidebar();
    appRoot.setAttribute('aria-hidden', 'true');
    appRoot.setAttribute('inert', '');
    mountNativeDialog({ tag: 'dialog', role: null, ariaModal: null, open: true });

    const read = readDerivedSidebarMount();
    expect(read.reason).toBeNull();
    expect(read.mount).toEqual({ sidebar: sidenav, anchor: list });
  });

  it('still rejects an unreachable inner pane inside bard-sidenav even while a native dialog is open', () => {
    const { appRoot, sidenav } = mountReactGeminiSidebar();
    sidenav.setAttribute('aria-hidden', 'true');
    sidenav.setAttribute('inert', '');
    appRoot.querySelector('[aria-hidden="false"]')!.setAttribute('aria-hidden', 'true');
    mountNativeDialog();

    const read = readDerivedSidebarMount();
    expect(read.reason).toBe('list-hidden');
    expect(read.mount).toBeNull();
  });

  it.each([
    ['no dialog is open', () => {}],
    ['only a hidden native dialog is mounted', () => mountNativeDialog({ visible: false })],
    ['only a zero-sized native dialog is mounted', () => mountNativeDialog({ laidOut: false })],
    [
      'only a native dialog inside the unreachable subtree is mounted',
      (sidenav: HTMLElement) => mountNativeDialog({ parent: sidenav }),
    ],
    ['only a Voyager dialog is open', () => mountNativeDialog({ className: 'gv-folder-dialog' })],
  ] as const)('still rejects an aria-hidden/inert bard-sidenav when %s', (_label, setupDialog) => {
    const { sidenav } = mountReactGeminiSidebar();
    sidenav.setAttribute('aria-hidden', 'true');
    sidenav.setAttribute('inert', '');
    setupDialog(sidenav);

    const read = readDerivedSidebarMount();
    expect(read.reason).toBe('list-hidden');
    expect(read.mount).toBeNull();
  });

  it('hides the inline panel when the list it sat above can no longer be derived', async () => {
    const { rows } = mountReactGeminiSidebar();
    await harness.runtime.start('sidebar');
    const panel = harness.runtime.panel!;
    expect(harness.runtime.mountStatus).toBe('inline-derived');

    rows.slice(1).forEach((row) => row.parentElement!.remove());
    await vi.advanceTimersByTimeAsync(14_000);

    expect(harness.floating.open).toHaveBeenCalled();
    expect(panel.isConnected && panel.style.display !== 'none').toBe(false);
  });

  it("reads a sidebar ⋮ menu as the row's own, with no <nav> or Angular list around it", () => {
    const { rows } = mountReactGeminiSidebar();
    const trigger = document.createElement('button');
    trigger.id = 'row-trigger';
    trigger.setAttribute('data-test-id', 'actions-menu-button');
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', 'row-menu');
    rows[1].appendChild(trigger);
    const panel = document.createElement('div');
    panel.id = 'row-menu';
    panel.setAttribute('role', 'menu');
    const item = document.createElement('div');
    item.setAttribute('role', 'menuitem');
    item.textContent = 'Pin';
    panel.appendChild(item);
    document.body.appendChild(panel);

    expect(getConversationMenuContext(panel)).toEqual({ menuType: 'sidebar', trigger });
  });

  it('files an Angular row by its own data-conversation-id when jslog and href are missing', () => {
    const row = document.createElement('gem-nav-list-item');
    row.setAttribute('data-test-id', 'conversation');
    row.setAttribute('data-conversation-id', 'c_481a0da02aae6f25');
    document.body.appendChild(row);
    expect(extractConversationId(row)).toBe('c_481a0da02aae6f25');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readDerivedSidebarMount } from '../derivedSidebarMount';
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
});

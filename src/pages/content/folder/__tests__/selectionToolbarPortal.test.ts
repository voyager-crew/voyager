import { afterEach, describe, expect, it, vi } from 'vitest';

import { sectionToolbarIcon } from '@/features/plugins/verbs/folders/sectionHeader';

import { SelectionToolbarHost } from '../selectionToolbar';

vi.mock('@/utils/i18n', () => ({ getTranslationSyncUnsafe: (key: string) => key }));

describe('floating multi-select toolbar on Gemini React sidebar', () => {
  afterEach(() => {
    document.body.replaceChildren();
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
      portalWhenTrapped: () => true,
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
});

/**
 * Thinking-level stars on Gemini's React model menu (#1113). The model menu
 * follows the reporter's snapshot; the submenu is a plain WAI-ARIA one that
 * has never been seen (see reactThinkingFixture).
 */
import { describe, expect, it, vi } from 'vitest';

import { toastDriver } from '@/tests/toastDriver';

import { setupModelLockerTests } from './modelLockerHarness';
import {
  isStarred,
  mountReactComposer,
  openModelMenu,
  openThinkingSubmenu,
  starOf,
} from './reactThinkingFixture';

describe('Thinking-level stars on the React interface (#1113, unverified submenu)', () => {
  const { startStars, mockSyncGet } = setupModelLockerTests();

  async function openBoth(options?: Parameters<typeof openThinkingSubmenu>[2]) {
    const trigger = mountReactComposer();
    await startStars();
    const { menu, row } = openModelMenu(trigger);
    await vi.advanceTimersByTimeAsync(200);
    const opened = openThinkingSubmenu(row, undefined, options);
    await vi.advanceTimersByTimeAsync(200);
    return { trigger, menu, row, ...opened };
  }

  it('stars every level row of the submenu the thinking row opened', async () => {
    const { menu, row, rows } = await openBoth();

    for (const level of ['Low', 'Medium', 'High']) {
      expect(starOf(rows[level])?.dataset.gvDefaultKind).toBe('thinking');
      expect(isStarred(rows[level])).toBe(false);
    }
    // The model rows keep their model stars; the opener gets none.
    expect(
      menu.querySelectorAll('.gv-default-star-btn[data-gv-default-kind="model"]'),
    ).toHaveLength(3);
    expect(starOf(row)).toBeNull();
  });

  it('finds the submenu without aria-controls when it is the one other open menu', async () => {
    const { rows } = await openBoth({ controls: false });
    expect(starOf(rows.Medium)).not.toBeNull();
  });

  it('stores a clicked level in the existing format and moves the star', async () => {
    const { rows } = await openBoth();

    starOf(rows.High)?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(chrome.storage.sync.set).toHaveBeenLastCalledWith(
      { gvDefaultThinkingLevel: { index: 2, label: 'High', mode: 'extended' } },
      expect.anything(),
    );
    expect(toastDriver.messages()).toContain('defaultThinkingLevelSet:High');
    expect(isStarred(rows.High)).toBe(true);

    starOf(rows.Medium)?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(chrome.storage.sync.set).toHaveBeenLastCalledWith(
      { gvDefaultThinkingLevel: { index: 1, label: 'Medium' } },
      expect.anything(),
    );
    expect(isStarred(rows.Medium)).toBe(true);
    expect(isStarred(rows.High)).toBe(false);
  });

  it('shows a stored default as starred, matched by label', async () => {
    mockSyncGet({ gvDefaultThinkingLevel: { index: 1, label: 'medium' } });
    const { rows } = await openBoth();
    expect(isStarred(rows.Medium)).toBe(true);
    expect(isStarred(rows.Low)).toBe(false);
    expect(isStarred(rows.High)).toBe(false);
  });

  it('stars nothing in an ambiguous submenu', async () => {
    const trigger = mountReactComposer();
    await startStars();

    // A level row that opens a further submenu.
    let { row } = openModelMenu(trigger);
    await vi.advanceTimersByTimeAsync(200);
    openThinkingSubmenu(row, [{ label: 'Low' }, { label: 'More', role: 'menuitem', popup: true }]);
    await vi.advanceTimersByTimeAsync(800);
    expect(document.querySelector('#thinking-menu .gv-default-star-btn')).toBeNull();

    // No rows at all.
    document.body.innerHTML = '';
    ({ row } = openModelMenu(mountReactComposer()));
    await vi.advanceTimersByTimeAsync(200);
    openThinkingSubmenu(row, []);
    await vi.advanceTimersByTimeAsync(800);
    expect(document.getElementById('thinking-menu')?.childElementCount).toBe(0);

    // Two candidate menus and no aria-controls to choose between them.
    document.body.innerHTML = '';
    ({ row } = openModelMenu(mountReactComposer()));
    await vi.advanceTimersByTimeAsync(200);
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div role="menu"><div role="menuitem"><div>Share</div></div></div>`,
    );
    openThinkingSubmenu(row, undefined, { controls: false });
    await vi.advanceTimersByTimeAsync(800);
    expect(document.querySelector('#thinking-menu .gv-default-star-btn')).toBeNull();
  });

  it('does not choose an unrelated portal while the controlled submenu is missing', async () => {
    const trigger = mountReactComposer();
    await startStars();
    const { row } = openModelMenu(trigger);
    const { submenu } = openThinkingSubmenu(row);
    row.setAttribute('aria-controls', 'not-mounted');
    await vi.advanceTimersByTimeAsync(800);
    expect(submenu.querySelector('.gv-default-star-btn')).toBeNull();
  });

  it('stars nothing while the thinking row is collapsed', async () => {
    const trigger = mountReactComposer();
    await startStars();
    const { row } = openModelMenu(trigger);
    await vi.advanceTimersByTimeAsync(200);
    const { submenu } = openThinkingSubmenu(row);
    row.setAttribute('aria-expanded', 'false');
    await vi.advanceTimersByTimeAsync(800);
    expect(submenu.querySelector('.gv-default-star-btn')).toBeNull();
  });
});

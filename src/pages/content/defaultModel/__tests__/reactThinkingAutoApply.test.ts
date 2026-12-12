/**
 * Auto-applying the starred thinking level on Gemini's React model menu
 * (#1113). The submenu is the unverified WAI-ARIA one from
 * reactThinkingFixture; the page here opens it on ArrowRight, or on a click
 * when `keyboard` is off, and closes a menu on Escape.
 */
import { describe, expect, it, vi } from 'vitest';

import { toastDriver } from '@/tests/toastDriver';

import { setupModelLockerTests } from './modelLockerHarness';
import {
  type LevelRow,
  mountReactComposer,
  openModelMenu,
  openThinkingSubmenu,
} from './reactThinkingFixture';

describe('React thinking-level auto-apply (#1113, unverified submenu)', () => {
  const { startAutoApply, mockSyncGet } = setupModelLockerTests();

  /** The harness resets modules, so read the instance the picker wrote to. */
  async function outcome() {
    const { readPickOutcome } = await import('../autoApplyOutcome');
    return readPickOutcome('thinking');
  }

  /** A React page whose picker opens on click and closes on Escape. */
  function reactPage({
    keyboard = true,
    levels,
  }: { keyboard?: boolean; levels?: LevelRow[] } = {}) {
    history.replaceState({}, '', '/u/0/app');
    // One pill line: the model, at the default level.
    const trigger = mountReactComposer('Neon');
    const events: string[] = [];
    const clicked: string[] = [];
    vi.spyOn(trigger, 'click').mockImplementation(() => {
      const { menu, row } = openModelMenu(trigger);
      const openSubmenu = () => {
        if (row.getAttribute('aria-expanded') === 'true') return;
        const { submenu, rows } = openThinkingSubmenu(row, levels);
        for (const [label, item] of Object.entries(rows)) {
          vi.spyOn(item, 'click').mockImplementation(() => clicked.push(label));
        }
        submenu.addEventListener('keydown', (event) => {
          if (event.key !== 'Escape') return;
          events.push('escape submenu');
          row.setAttribute('aria-expanded', 'false');
          document.getElementById('thinking-portal')?.remove();
        });
      };
      row.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight') return;
        events.push('arrow right');
        if (keyboard) openSubmenu();
      });
      vi.spyOn(row, 'click').mockImplementation(() => {
        events.push('row click');
        openSubmenu();
      });
      menu.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || event.target !== menu) return;
        events.push('escape menu');
        trigger.setAttribute('aria-expanded', 'false');
        document.getElementById('model-portal')?.remove();
      });
    });
    return { trigger, events, clicked };
  }

  it('opens the submenu by keyboard, clicks the stored level and closes both menus', async () => {
    mockSyncGet({ gvDefaultThinkingLevel: { index: 2, label: 'High', mode: 'extended' } });
    const { trigger, events, clicked } = reactPage({
      levels: [{ label: 'Low', checked: true }, { label: 'Medium' }, { label: 'High' }],
    });

    await startAutoApply();
    await vi.advanceTimersByTimeAsync(1600);

    expect(trigger.click).toHaveBeenCalledTimes(1);
    expect(clicked).toEqual(['High']);
    expect(events).toEqual(['arrow right', 'escape submenu', 'escape menu']);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(await outcome()).toEqual({
      result: 'switched',
      reason: 'clicked',
      ui: 'react',
    });
  });

  it('clicks the thinking row when ArrowRight opened nothing', async () => {
    mockSyncGet({ gvDefaultThinkingLevel: { index: 1, label: 'medium' } });
    const { events, clicked } = reactPage({ keyboard: false });

    await startAutoApply();
    await vi.advanceTimersByTimeAsync(2000);

    expect(events.slice(0, 2)).toEqual(['arrow right', 'row click']);
    expect(clicked).toEqual(['Medium']);
  });

  it('leaves the levels alone and closes the menus when no level matches', async () => {
    // A legacy entry (no mode) whose label is not on the page never matches by index.
    mockSyncGet({ gvDefaultThinkingLevel: { index: 1, label: 'Extended' } });
    const { trigger, events, clicked } = reactPage();

    await startAutoApply();
    await vi.advanceTimersByTimeAsync(5000);

    expect(trigger.click).toHaveBeenCalledTimes(1);
    expect(clicked).toEqual([]);
    expect(events).toEqual(['arrow right', 'escape submenu', 'escape menu']);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(await outcome()).toMatchObject({ result: 'failed', reason: 'no-match' });
    // Quiet: an unverified path never raises the "couldn't auto-apply" warning.
    expect(toastDriver.messages()).toEqual([]);
  });

  it('matches a stored index only while it keeps its stored mode', async () => {
    mockSyncGet({ gvDefaultThinkingLevel: { index: 2, label: 'Hoch', mode: 'extended' } });
    const { clicked } = reactPage();

    await startAutoApply();
    await vi.advanceTimersByTimeAsync(1600);

    expect(clicked).toEqual([]);
    expect(await outcome()).toMatchObject({ reason: 'already-selected' });
  });

  it('closes the model menu untouched when the submenu never opens', async () => {
    mockSyncGet({ gvDefaultThinkingLevel: { index: 2, label: 'High', mode: 'extended' } });
    const { trigger, events } = reactPage({ keyboard: false });
    vi.spyOn(trigger, 'click').mockImplementation(() => {
      const { menu, row } = openModelMenu(trigger);
      vi.spyOn(row, 'click').mockImplementation(() => events.push('row click'));
      menu.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') events.push('escape menu');
      });
    });

    await startAutoApply();
    await vi.advanceTimersByTimeAsync(3000);

    expect(trigger.click).toHaveBeenCalledTimes(1);
    expect(events).toEqual(['row click', 'escape menu']);
    expect(await outcome()).toMatchObject({ result: 'failed', reason: 'no-submenu' });
    expect(toastDriver.messages()).toEqual([]);
  });
});

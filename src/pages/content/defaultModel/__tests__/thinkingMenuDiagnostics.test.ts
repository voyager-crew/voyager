/**
 * The site check's thinking-submenu evidence (#1113). The model menu follows
 * the reporter's snapshot; the submenu is the unverified one from
 * reactThinkingFixture. Every visible text is a secret that must not reach
 * the rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  collectSiteCheckDiagnostics,
  resetSiteCheckDiagnosticsForTest,
} from '@/core/services/siteCheckDiagnostics';

import { recordPickOutcome, clearPickOutcomes } from '../autoApplyOutcome';
import {
  MENU_SNAPSHOT_DELAY_MS,
  MENU_SNAPSHOT_RETRY_MS,
  MODEL_MENU_DIAGNOSTICS_NAME,
  startModelMenuDiagnostics,
} from '../menuDiagnostics';
import { THINKING_MENU_DIAGNOSTICS_NAME } from '../thinkingMenuDiagnostics';
import { mountReactComposer, openModelMenu, openThinkingSubmenu } from './reactThinkingFixture';

const SECRETS = [
  { label: 'Secret Low', checked: true },
  { label: 'Secret Medium' },
  { label: 'Secret High' },
];

function section(name: string) {
  const found = collectSiteCheckDiagnostics().find((entry) => entry.name === name);
  expect(found).toBeDefined();
  return found!;
}

const rowsOf = (name: string) =>
  Object.fromEntries(section(name).rows.map((row) => [row.key, row.value]));

let lifetime: AbortController;

beforeEach(() => {
  vi.useFakeTimers();
  lifetime = new AbortController();
});

afterEach(() => {
  lifetime.abort();
  resetSiteCheckDiagnosticsForTest();
  clearPickOutcomes();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('thinking submenu diagnostics', () => {
  it('asks for the submenu to be opened while it never was', () => {
    mountReactComposer();
    startModelMenuDiagnostics(lifetime.signal);
    expect(rowsOf(THINKING_MENU_DIAGNOSTICS_NAME)).toEqual({
      'submenu opens seen': '0',
      'thinking auto-apply result': 'none',
      'thinking auto-apply reason': '—',
      'thinking auto-apply menu': '—',
      'submenu snapshot': 'open the thinking level submenu once, then run the check',
    });
  });

  it('snapshots the submenu the thinking row opened, without any of its text', async () => {
    const trigger = mountReactComposer('Secret Pill');
    startModelMenuDiagnostics(lifetime.signal);
    const { row } = openModelMenu(trigger);
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_DELAY_MS + 10);
    openThinkingSubmenu(row, SECRETS);
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_DELAY_MS + 10);

    expect(rowsOf(THINKING_MENU_DIAGNOSTICS_NAME)).toMatchObject({
      'submenu opens seen': '1',
      snapshot: 'first',
      'row expanded': 'yes',
      'row has aria-controls': 'yes',
      'aria-controls resolved': 'yes',
      'aria-controls target role': 'menu',
      'other open menus': '1',
      'other menus inside model menu': '0',
      'submenu found by': 'controls',
      'snapshot target': 'found submenu',
      'rows by role': 'menuitemradio ×3',
      'aria-haspopup values': 'none',
      'row aria-checked': 'false ×2, true ×1',
      groups: '0',
      'items selector matches': '3',
      'level rows': '3',
      'level rows opening menus': '0',
      reactThinkingItems: '3',
      'stars in menu': '0',
    });
    const thinking = section(THINKING_MENU_DIAGNOSTICS_NAME);
    expect(thinking.structure?.[0]).toBe(
      // As the reporter's 2.4.3 site check printed it.
      'div[role=menu][data-side=inline-start][data-align=end][data-open][data-nested][data-base-ui-focusable][data-rootownerid]',
    );
    expect(thinking.structure).toContain(
      '  div[role=menuitemradio][aria-checked=true][data-ve-uid]',
    );
    // The model menu's own snapshot is still the model menu's.
    expect(rowsOf(MODEL_MENU_DIAGNOSTICS_NAME)).toMatchObject({ 'menu found by': 'controls' });
    const text = JSON.stringify(collectSiteCheckDiagnostics());
    expect(text).not.toMatch(/Secret|thinking-menu|model-menu|thinking-row/);
  });

  it('retries once when the first look finds no submenu', async () => {
    const trigger = mountReactComposer();
    startModelMenuDiagnostics(lifetime.signal);
    const { row } = openModelMenu(trigger);
    row.setAttribute('aria-expanded', 'true');
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_DELAY_MS + 10);
    expect(rowsOf(THINKING_MENU_DIAGNOSTICS_NAME)).toMatchObject({
      snapshot: 'first',
      'submenu found by': 'none',
      'snapshot target': 'none',
    });

    row.setAttribute('aria-expanded', 'false');
    openThinkingSubmenu(row, SECRETS, { controls: false });
    // The row expanding again counts as a second open; let the first retry land first.
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_RETRY_MS);
    expect(rowsOf(THINKING_MENU_DIAGNOSTICS_NAME)).toMatchObject({
      'submenu found by': 'single',
      reactThinkingItems: '3',
    });
  });

  it('reports the last auto-apply outcome as closed words', () => {
    mountReactComposer();
    startModelMenuDiagnostics(lifetime.signal);
    recordPickOutcome('model', { result: 'unchanged', reason: 'pill-matches', ui: 'react' });
    recordPickOutcome('thinking', { result: 'failed', reason: 'no-submenu', ui: 'react' });
    expect(rowsOf(MODEL_MENU_DIAGNOSTICS_NAME)).toMatchObject({
      'model auto-apply result': 'unchanged',
      'model auto-apply reason': 'pill-matches',
      'model auto-apply menu': 'react',
    });
    expect(rowsOf(THINKING_MENU_DIAGNOSTICS_NAME)).toMatchObject({
      'thinking auto-apply result': 'failed',
      'thinking auto-apply reason': 'no-submenu',
    });
  });
});

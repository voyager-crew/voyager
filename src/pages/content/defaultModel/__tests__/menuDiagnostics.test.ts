/**
 * The site check's model-menu evidence (#1113). The React trigger and composer follow the
 * reporter's picks (`bard-mode-menu-button` in the form holding the Lexical prompt input); the open
 * menu's real markup is unknown, so the menu here is a Base UI style WAI-ARIA menu, and one case
 * opens no menu at all. Every visible text is a secret that must not reach the rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  collectSiteCheckDiagnostics,
  resetSiteCheckDiagnosticsForTest,
} from '@/core/services/siteCheckDiagnostics';

import {
  MENU_SNAPSHOT_DELAY_MS,
  MENU_SNAPSHOT_RETRY_MS,
  MODEL_MENU_DIAGNOSTICS_NAME,
  startModelMenuDiagnostics,
} from '../menuDiagnostics';

function mountReactComposer(): HTMLButtonElement {
  document.body.innerHTML = `<main><div data-chat-composer-dock><form>
    <div data-ve-uid><div role="textbox" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"><p><br></p></div>
      <div><span><button id="trigger" type="button" data-test-id="bard-mode-menu-button" aria-haspopup="menu" aria-expanded="false" data-base-ui-tooltip-trigger><span><bdi>Secret Pill</bdi></span></button></span></div>
    </div></form></div></main>`;
  return document.getElementById('trigger') as HTMLButtonElement;
}

function row(name: string, checked = false): string {
  return `<div role="menuitemradio" aria-checked="${checked}" tabindex="-1" aria-label="${name} label"><span aria-hidden="true">check</span><div><span>${name}</span></div></div>`;
}

function openReactMenu(trigger: HTMLElement, controls: boolean): void {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div data-base-ui-portal><div data-base-ui-positioner><div id="base-ui-menu-7" role="menu" aria-orientation="vertical" title="Secret title">
      <div role="group">${row('Secret Fast', true)}${row('Secret Pro')}</div>
      <div role="group">${row('Secret Standard', true)}${row('Secret Extended')}</div>
      <div role="menuitem" aria-haspopup="menu"><span>Secret more</span></div>
    </div></div></div>`,
  );
  if (controls) trigger.setAttribute('aria-controls', 'base-ui-menu-7');
  trigger.setAttribute('aria-expanded', 'true');
}

function rows(): Record<string, string> {
  const [section] = collectSiteCheckDiagnostics();
  expect(section.name).toBe(MODEL_MENU_DIAGNOSTICS_NAME);
  return Object.fromEntries(section.rows.map((r) => [r.key, r.value]));
}

let lifetime: AbortController;

beforeEach(() => {
  vi.useFakeTimers();
  lifetime = new AbortController();
});

afterEach(() => {
  lifetime.abort();
  resetSiteCheckDiagnosticsForTest();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('model menu diagnostics', () => {
  it('asks for the menu to be opened while it never was', () => {
    mountReactComposer();
    startModelMenuDiagnostics(lifetime.signal);
    expect(rows()).toEqual({
      'trigger found': 'yes',
      'menu opens seen': '0',
      'model auto-apply result': 'none',
      'model auto-apply reason': '—',
      'model auto-apply menu': '—',
      'menu snapshot': 'open the model menu once, then run the check',
    });
  });

  it('snapshots a React menu named by aria-controls, without any of its text', async () => {
    const trigger = mountReactComposer();
    startModelMenuDiagnostics(lifetime.signal);
    openReactMenu(trigger, true);
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_DELAY_MS + 10);

    expect(rows()).toMatchObject({
      'menu opens seen': '1',
      snapshot: 'first',
      'trigger interface': 'react',
      'trigger has id': 'yes',
      'trigger has aria-controls': 'yes',
      'aria-controls resolved': 'yes',
      'aria-controls target role': 'menu',
      'open menus': '1',
      'menu found by': 'controls',
      'snapshot target': 'found menu',
      'rows by role': 'menuitemradio ×4, group ×2, menuitem ×1',
      'aria-haspopup values': 'menu ×1',
      'row aria-checked': 'false ×2, true ×2, unset ×1',
      groups: '2',
      'items selector matches': '5',
      reactModelItems: '2',
      'stars in menu': '0',
    });
    const [section] = collectSiteCheckDiagnostics();
    expect(section.structure?.[0]).toBe('div[role=menu][aria-orientation=vertical]');
    expect(section.structure).toContain('    div[role=menuitemradio][aria-checked=true]');
    const text = JSON.stringify(section);
    expect(text).not.toMatch(/Secret|label|base-ui-menu-7/);
  });

  it('retries once when the first look finds no menu, and keeps the latest', async () => {
    const trigger = mountReactComposer();
    startModelMenuDiagnostics(lifetime.signal);
    trigger.setAttribute('aria-expanded', 'true');
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_DELAY_MS + 10);
    expect(rows()).toMatchObject({
      snapshot: 'first',
      'trigger has aria-controls': 'no',
      'aria-controls resolved': '—',
      'open menus': '0',
      'menu found by': 'none',
      'snapshot target': 'none',
    });

    openReactMenu(trigger, false);
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_RETRY_MS);
    expect(rows()).toMatchObject({
      snapshot: 'retry',
      'open menus': '1',
      'menu found by': 'single',
      reactModelItems: '2',
    });
  });

  it('never snapshots another dialog when the model menu is not found', async () => {
    const trigger = mountReactComposer();
    startModelMenuDiagnostics(lifetime.signal);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="dialog"><div class="share-sheet"><span>Secret share</span></div></div>',
    );
    trigger.setAttribute('aria-expanded', 'true');
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_DELAY_MS + 10);
    expect(rows()).toMatchObject({ 'open menus': '0', 'snapshot target': 'none' });
    const [section] = collectSiteCheckDiagnostics();
    expect(section.structure ?? []).toEqual([]);
  });

  it('describes an Angular menu without React-only verdicts', async () => {
    document.body.innerHTML = `<input-area-v2><button data-test-id="bard-mode-menu-button" aria-haspopup="menu" aria-expanded="false">Secret</button></input-area-v2>
      <div class="cdk-overlay-pane"><div class="mat-mdc-menu-panel gds-mode-switch-menu" role="menu">
        <button role="menuitemradio" data-mode-id="secret-id" aria-checked="true"><span class="mode-title">Secret</span></button>
        <button role="menuitemradio" data-mode-id="other-id" aria-checked="false"><span class="mode-title">Other</span></button>
      </div></div>`;
    startModelMenuDiagnostics(lifetime.signal);
    document.querySelector('button')!.setAttribute('aria-expanded', 'true');
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_DELAY_MS + 10);
    expect(rows()).toMatchObject({
      'trigger interface': 'angular',
      'open menus': '1',
      'open menus outside angular': '0',
      'menu found by': 'n/a',
      'snapshot target': 'menu',
      'items selector matches': '2',
      reactModelItems: '—',
    });
    expect(JSON.stringify(collectSiteCheckDiagnostics())).not.toMatch(/Secret|secret-id/);
  });

  it('unregisters and stops watching when the feature stops', async () => {
    const trigger = mountReactComposer();
    startModelMenuDiagnostics(lifetime.signal);
    lifetime.abort();
    openReactMenu(trigger, true);
    await vi.advanceTimersByTimeAsync(MENU_SNAPSHOT_DELAY_MS + 10);
    expect(collectSiteCheckDiagnostics()).toEqual([]);
  });
});

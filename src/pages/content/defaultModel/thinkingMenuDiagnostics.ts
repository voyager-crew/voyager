/**
 * The site check's evidence for the thinking-level submenu of Gemini's React
 * model menu (#1113): the submenu has never been seen, so each time the menu's
 * thinking row expands, this records what the star code would meet there.
 * Same rules as the model menu snapshot: roles, enumerated ARIA values,
 * counts and the sanitized skeleton only, no text, label or id value.
 */
import { getBundledGeminiSelectorView } from '@/core/gemini/selectors';
import type { DiagnosticContribution, DiagnosticRow } from '@/core/services/siteCheckDiagnostics';

import { type PickKind, readPickOutcome } from './autoApplyOutcome';
import { describeMenuTarget, roleWord } from './menuDiagnosticsRows';
import { findReactModelMenu } from './modelPickerReact';
import {
  findReactThinkingRow,
  matchReactThinkingSubmenu,
  reactThinkingItems,
} from './modelPickerReactThinking';
import { pickerSelector } from './modelPickerSelectors';

export const THINKING_MENU_DIAGNOSTICS_NAME = 'gemini-default-thinking';
const MENU = '[role="menu"]';
const STAR = '.gv-default-star-btn';
const LEVEL_ROWS = '[role="menuitemradio"], [role="menuitem"]';

const containers = () => pickerSelector(getBundledGeminiSelectorView(), 'modelPicker.container');

/** The React model menu's thinking row when `target` is it, else null. */
export function reactThinkingRowFor(
  target: HTMLElement,
  trigger: HTMLElement | null,
): HTMLElement | null {
  const menu = findReactModelMenu(trigger, containers());
  return menu && findReactThinkingRow(menu) === target ? target : null;
}

/** One snapshot of the submenu `row` has open, as rows and a skeleton. */
export function snapshotThinkingSubmenu(
  row: HTMLElement,
  trigger: HTMLElement,
  doc: Document = document,
): DiagnosticContribution {
  const angular = containers();
  const menu = findReactModelMenu(trigger, angular);
  const controlsId = row.getAttribute('aria-controls');
  const controlled = controlsId ? doc.getElementById(controlsId) : null;
  const others = Array.from(doc.querySelectorAll<HTMLElement>(MENU)).filter(
    (open) => open.isConnected && open !== menu && !open.contains(row),
  );
  const match = menu ? matchReactThinkingSubmenu(row, menu, trigger, angular) : null;
  const rows: DiagnosticRow[] = [
    { key: 'row expanded', value: row.getAttribute('aria-expanded') === 'true' },
    { key: 'row has aria-controls', value: controlsId !== null },
    { key: 'aria-controls resolved', value: controlsId === null ? null : controlled !== null },
    { key: 'aria-controls target role', value: controlled ? roleWord(controlled) : null },
    { key: 'other open menus', value: others.length },
    {
      key: 'other menus inside model menu',
      value: menu ? others.filter((open) => menu.contains(open)).length : null,
    },
    { key: 'submenu found by', value: match?.foundBy ?? 'none' },
  ];
  if (!match) return { rows: [...rows, { key: 'snapshot target', value: 'none' }] };
  const { submenu } = match;
  const own = Array.from(submenu.querySelectorAll(LEVEL_ROWS)).filter(
    (level) => level.closest(MENU) === submenu,
  );
  const described = describeMenuTarget(
    submenu,
    pickerSelector(getBundledGeminiSelectorView(), 'modelPicker.items'),
    STAR,
  );
  return {
    ...described,
    rows: [
      ...rows,
      { key: 'snapshot target', value: 'found submenu' },
      ...described.rows.slice(0, 5),
      { key: 'level rows', value: own.length },
      {
        key: 'level rows opening menus',
        value: own.filter((level) => level.hasAttribute('aria-haspopup')).length,
      },
      { key: 'reactThinkingItems', value: reactThinkingItems(submenu).length },
      ...described.rows.slice(5),
    ],
  };
}

/** The last automatic pick of `kind`, as closed words. */
export function pickOutcomeRows(kind: PickKind): DiagnosticRow[] {
  const outcome = readPickOutcome(kind);
  return [
    { key: `${kind} auto-apply result`, value: outcome?.result ?? 'none' },
    { key: `${kind} auto-apply reason`, value: outcome?.reason ?? null },
    { key: `${kind} auto-apply menu`, value: outcome?.ui ?? null },
  ];
}

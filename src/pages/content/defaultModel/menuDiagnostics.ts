/**
 * The site check's evidence for the default-model star on Gemini (#1113): the
 * open model menu's markup is unknown on the React interface, so each time the
 * picker's trigger opens, this takes one snapshot of what the star code would
 * meet (shortly after, and once more if no menu showed yet) and keeps only the
 * latest. Roles, enumerated ARIA values, counts and the sanitized skeleton
 * only: no model name, label, title or text is read.
 */
import { getBundledGeminiSelectorView } from '@/core/gemini/selectors';
import {
  type DiagnosticContribution,
  type DiagnosticRow,
  formatHistogram,
  registerSiteCheckDiagnostics,
} from '@/core/services/siteCheckDiagnostics';
import { buildSkeleton } from '@/features/plugins/verbs/siteCheck/skeleton';

import { findReactModelMenu, isReactPickerTrigger, reactModelItems } from './modelPickerReact';
import { firstPickerMatch, pickerSelector } from './modelPickerSelectors';

export const MODEL_MENU_DIAGNOSTICS_NAME = 'gemini-default-model';
export const MENU_SNAPSHOT_DELAY_MS = 150;
export const MENU_SNAPSHOT_RETRY_MS = 500;
const MENU = '[role="menu"]';
const STAR = '.gv-default-star-btn';
const ROLE = /^[a-z]{1,20}$/;
const POPUP_VALUES = new Set(['true', 'false', 'menu', 'listbox', 'tree', 'grid', 'dialog']);
const CHECKED_VALUES = new Set(['true', 'false', 'mixed']);
// Shallow on purpose: every row (a thinking-level opener is last) must fit, not one row's insides.
const MENU_SKELETON = {
  depth: 3,
  nodes: 40,
  children: 10,
  classes: 0,
  data: 4,
} as const;

const enumerated = (value: string | null, allowed: ReadonlySet<string>): string =>
  value === null ? 'unset' : allowed.has(value) ? value : 'other';

function roleWord(element: Element): string {
  const role = element.getAttribute('role');
  return role === null ? 'none' : ROLE.test(role) ? role : 'other';
}

/** One snapshot of the menu `trigger` has open, as rows and a skeleton. */
export function snapshotModelMenu(
  trigger: HTMLElement,
  doc: Document = document,
): DiagnosticContribution {
  const bundled = getBundledGeminiSelectorView();
  const containers = pickerSelector(bundled, 'modelPicker.container');
  const itemSelector = pickerSelector(bundled, 'modelPicker.items');
  const react = isReactPickerTrigger(trigger);
  const controlsId = trigger.getAttribute('aria-controls');
  const controlled = controlsId ? doc.getElementById(controlsId) : null;
  const menus = Array.from(doc.querySelectorAll<HTMLElement>(MENU)).filter(
    (menu) => menu.isConnected && !menu.contains(trigger),
  );
  const reactMenus = menus.filter((menu) => !menu.closest(containers));
  const found = findReactModelMenu(trigger, containers);
  const foundBy = !react ? 'n/a' : !found ? 'none' : controlled ? 'controls' : 'single';
  // Only the model menu, or the one menu open: another dialog's structure is not this report's.
  const target = found ?? (menus.length === 1 ? menus[0] : null);
  const rows: DiagnosticRow[] = [
    { key: 'trigger interface', value: react ? 'react' : 'angular' },
    { key: 'trigger has id', value: trigger.id !== '' },
    { key: 'trigger has aria-controls', value: controlsId !== null },
    {
      key: 'aria-controls resolved',
      value: controlsId === null ? null : controlled !== null,
    },
    {
      key: 'aria-controls target role',
      value: controlled ? roleWord(controlled) : null,
    },
    { key: 'open menus', value: menus.length },
    { key: 'open menus outside angular', value: reactMenus.length },
    {
      key: 'open listboxes',
      value: doc.querySelectorAll('[role="listbox"]').length,
    },
    {
      key: 'open dialogs',
      value: doc.querySelectorAll('[role="dialog"]').length,
    },
    { key: 'menu found by', value: foundBy },
  ];
  if (!target) return { rows: [...rows, { key: 'snapshot target', value: 'none' }] };
  const described = Array.from(target.querySelectorAll('[role]'));
  const roles = described.map(roleWord);
  const popups = Array.from(target.querySelectorAll('[aria-haspopup]'), (node) =>
    enumerated(node.getAttribute('aria-haspopup'), POPUP_VALUES),
  );
  const checked = Array.from(
    target.querySelectorAll('[role^="menuitem"], [role="option"]'),
    (node) =>
      enumerated(
        node.getAttribute('aria-checked') ?? node.getAttribute('aria-selected'),
        CHECKED_VALUES,
      ),
  );
  const skeleton = buildSkeleton(target, () => true, MENU_SKELETON);
  return {
    rows: [
      ...rows,
      {
        key: 'snapshot target',
        value: found ? 'found menu' : roleWord(target),
      },
      { key: 'rows by role', value: formatHistogram(roles, 8) },
      { key: 'aria-haspopup values', value: formatHistogram(popups) },
      { key: 'row aria-checked', value: formatHistogram(checked) },
      {
        key: 'groups',
        value: target.querySelectorAll('[role="group"]').length,
      },
      {
        key: 'items selector matches',
        value: target.querySelectorAll(itemSelector).length,
      },
      {
        key: 'reactModelItems',
        value: found ? reactModelItems(found, itemSelector).length : null,
      },
      { key: 'stars in menu', value: target.querySelectorAll(STAR).length },
    ],
    structure: skeleton.lines,
    structureTruncated: skeleton.truncated,
  };
}

/** The picker's packaged trigger; null when the page has none or the lookup fails. */
function findTrigger(doc: Document): HTMLElement | null {
  try {
    return firstPickerMatch(doc, getBundledGeminiSelectorView(), 'modelPicker.trigger');
  } catch {
    return null;
  }
}

/**
 * Watch the trigger and keep the latest snapshot while `signal` lives, and
 * register it with the site check. Passive: it never opens or closes a menu.
 */
export function startModelMenuDiagnostics(signal: AbortSignal, doc: Document = document): void {
  if (signal.aborted || !doc.body) return;
  let latest: DiagnosticContribution | null = null;
  let opens = 0;
  const timers = new Set<number>();
  const later = (ms: number, run: () => void): void => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      if (!signal.aborted) run();
    }, ms);
    timers.add(timer);
  };
  const take = (trigger: HTMLElement, retry: boolean): void => {
    const snapshot = snapshotModelMenu(trigger, doc);
    latest = {
      ...snapshot,
      rows: [{ key: 'snapshot', value: retry ? 'retry' : 'first' }, ...snapshot.rows],
    };
    const noMenu = snapshot.rows.some((row) => row.key === 'menu found by' && row.value === 'none');
    if (!retry && noMenu) later(MENU_SNAPSHOT_RETRY_MS, () => take(trigger, true));
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target;
      if (!(target instanceof HTMLElement) || target.getAttribute('aria-expanded') !== 'true')
        continue;
      if (target !== findTrigger(doc)) continue;
      opens++;
      later(MENU_SNAPSHOT_DELAY_MS, () => take(target, false));
    }
  });
  observer.observe(doc.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-expanded'],
  });
  const unregister = registerSiteCheckDiagnostics(MODEL_MENU_DIAGNOSTICS_NAME, () => {
    const trigger = findTrigger(doc);
    const header: DiagnosticRow[] = [
      { key: 'trigger found', value: trigger !== null },
      { key: 'menu opens seen', value: opens },
    ];
    if (!latest) {
      return {
        rows: [
          ...header,
          {
            key: 'menu snapshot',
            value: 'open the model menu once, then run the check',
          },
        ],
      };
    }
    return { ...latest, rows: [...header, ...latest.rows] };
  });
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
      unregister();
    },
    { once: true },
  );
}

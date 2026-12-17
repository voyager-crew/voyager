/**
 * The thinking-level submenu of Gemini's React model menu (#1113), found by
 * ARIA alone.
 *
 * The reporter's 2.4.3 site check shows the opener (one
 * `[role="menuitem"][aria-haspopup="menu"]` row after the model rows) and its
 * submenu: a nested Base UI menu of three `menuitemradio` rows. This still
 * assumes only what a WAI-ARIA submenu promises: while the opener is expanded, its submenu is a `[role="menu"]`,
 * named by the opener's `aria-controls` or, failing that, the one other open
 * menu. Its rows are radio items or plain items. Anything else (two openers,
 * two candidate menus, a row that opens a further submenu, a row without a
 * name) makes these lookups find nothing, so no star goes in and no level is
 * picked.
 */
import { closeReactModelMenu, findReactModelMenu, readReactItemLabel } from './modelPickerReact';

const MENU = '[role="menu"]';
const OPENER = '[role="menuitem"][aria-haspopup="menu"]';
const LEVEL_ROWS = '[role="menuitemradio"], [role="menuitem"]';

export type ReactSubmenuMatch = { submenu: HTMLElement; foundBy: 'controls' | 'single' };

/** The model menu's one submenu opener, or null when it has none or several. */
export function findReactThinkingRow(menu: HTMLElement): HTMLElement | null {
  const openers = Array.from(menu.querySelectorAll<HTMLElement>(OPENER)).filter(
    (row) => row.closest(MENU) === menu && row.getAttribute('aria-disabled') !== 'true',
  );
  return openers.length === 1 ? openers[0] : null;
}

/**
 * The submenu `row` has open, and how it was found, or null. `angularContainers`
 * is the packaged container selector: a menu inside one is Angular's.
 */
export function matchReactThinkingSubmenu(
  row: HTMLElement,
  modelMenu: HTMLElement,
  trigger: HTMLElement,
  angularContainers: string,
): ReactSubmenuMatch | null {
  if (row.getAttribute('aria-expanded') !== 'true') return null;
  const usable = (menu: HTMLElement | null): menu is HTMLElement =>
    Boolean(
      menu?.isConnected &&
      !menu.closest('[hidden], [aria-hidden="true"]') &&
      menu !== modelMenu &&
      !menu.contains(row) &&
      !menu.contains(trigger) &&
      !menu.closest(angularContainers),
    );
  const controlsId = row.getAttribute('aria-controls');
  const controlled = controlsId ? document.getElementById(controlsId) : null;
  if (controlsId && !controlled) return null;
  if (controlled) {
    const menu = controlled.matches(MENU)
      ? controlled
      : (controlled.querySelector<HTMLElement>(MENU) ?? controlled.closest<HTMLElement>(MENU));
    return usable(menu) ? { submenu: menu, foundBy: 'controls' } : null;
  }
  const menus = Array.from(document.querySelectorAll<HTMLElement>(MENU)).filter(usable);
  return menus.length === 1 ? { submenu: menus[0], foundBy: 'single' } : null;
}

/**
 * The level rows of a React submenu, in order, or none when the submenu is
 * ambiguous: no rows, a row that opens a further submenu, or a nameless row.
 */
export function reactThinkingItems(submenu: HTMLElement): HTMLElement[] {
  const rows = Array.from(submenu.querySelectorAll<HTMLElement>(LEVEL_ROWS)).filter(
    (row) => row.closest(MENU) === submenu,
  );
  const labels = new Set<string>();
  for (const row of rows) {
    if (
      row.hasAttribute('aria-haspopup') ||
      row.matches('[disabled], [aria-disabled="true"], [hidden], [aria-hidden="true"]')
    )
      return [];
    const label = readReactItemLabel(row).toLowerCase().trim();
    if (!label || labels.has(label)) return [];
    labels.add(label);
  }
  return rows;
}

/**
 * The row a stored level names on the React submenu, or -1. Stricter than the
 * Angular resolver, which maps any unmatched later index to the deepest row:
 * here the label must match exactly (ignoring case), or else the stored index
 * must still carry the stored mode for this row count. A legacy entry without
 * a mode never matches by index.
 */
export function resolveReactThinkingIndex(
  labels: readonly string[],
  target: { index: number; label: string; mode?: string },
  modeForRow: (index: number, count: number) => string | undefined,
): number {
  const wanted = target.label.toLowerCase().trim();
  const byLabel = wanted ? labels.findIndex((label) => label.toLowerCase().trim() === wanted) : -1;
  if (byLabel !== -1) return byLabel;
  const { index, mode } = target;
  if (!mode || !Number.isInteger(index) || index < 0 || index >= labels.length) return -1;
  return modeForRow(index, labels.length) === mode ? index : -1;
}

/** A row's selected state on the React submenu: its `aria-checked`. */
export function isReactLevelSelected(row: HTMLElement): boolean {
  return row.getAttribute('aria-checked') === 'true';
}

function key(target: HTMLElement, name: 'ArrowRight' | 'Escape'): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, code: name, bubbles: true, cancelable: true }),
  );
}

/** Open the submenu from its row by keyboard: ArrowRight never toggles an open one shut. */
export function openReactThinkingSubmenu(row: HTMLElement): void {
  if (row.getAttribute('aria-expanded') === 'true') return;
  row.focus({ preventScroll: true });
  key(row, 'ArrowRight');
}

/** Close a submenu (then its parent separately): Escape on the submenu itself. */
export function escapeReactMenu(menu: HTMLElement): void {
  key(menu, 'Escape');
}

/** The submenu the React picker's thinking row has open, with its row and menu. */
export function findReactThinkingSubmenu(
  trigger: HTMLElement | null,
  angularContainers: string,
): (ReactSubmenuMatch & { row: HTMLElement; menu: HTMLElement }) | null {
  const menu = findReactModelMenu(trigger, angularContainers);
  const row = menu ? findReactThinkingRow(menu) : null;
  if (!trigger || !menu || !row) return null;
  const match = matchReactThinkingSubmenu(row, menu, trigger, angularContainers);
  return match ? { ...match, row, menu } : null;
}

/** Close the React picker: its open thinking submenu first, then the model menu. */
export function closeReactMenus(trigger: HTMLElement | null, angularContainers: string): void {
  const open = findReactThinkingSubmenu(trigger, angularContainers);
  if (open) escapeReactMenu(open.submenu);
  closeReactModelMenu(trigger, angularContainers);
}

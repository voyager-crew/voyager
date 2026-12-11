/**
 * Gemini A/B-serves two sidebars. Behaviour written for the rebuilt React one
 * (Base UI menus, hover-mounted ⋮, StyleX rows, #1113) applies only once that
 * sidebar is positively recognised, so the Angular sidebar keeps its own paths.
 */

const ROW_SELECTOR = '[data-test-id="conversation"]';
/** The React row names its chat on a Base UI tooltip link (`a[data-conversation-id]`). */
const REACT_ROW_MARKERS = '[data-base-ui-tooltip-trigger], a[data-conversation-id]';
/** Any of these proves an Angular row (gem-nav-list-item, mat list item, Material icons). */
const ANGULAR_ROW_MARKERS =
  'gem-nav-list-item, gem-icon-button, mat-icon, .mat-mdc-list-item, .mat-mdc-tooltip-trigger';
const ANGULAR_ACTIONS = '.conversation-actions-container';

/** Whether `row` is a conversation row of Gemini's React sidebar. */
export function isReactSidebarRow(row: Element): boolean {
  if (row.closest(ANGULAR_ROW_MARKERS) || row.querySelector(ANGULAR_ROW_MARKERS)) return false;
  if (row.matches('.conversation') || row.parentElement?.querySelector(ANGULAR_ACTIONS)) {
    return false;
  }
  return row.querySelector(REACT_ROW_MARKERS) !== null;
}

/** Whether the page shows Gemini's React sidebar: one of its rows is recognised. */
export function hasReactSidebar(root: ParentNode = document): boolean {
  const marker = root.querySelector(
    `${ROW_SELECTOR} [data-base-ui-tooltip-trigger], ${ROW_SELECTOR} a[data-conversation-id]`,
  );
  const row = marker?.closest(ROW_SELECTOR);
  return !!row && isReactSidebarRow(row);
}

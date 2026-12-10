/**
 * Where the folder panel goes in Gemini's rebuilt sidebar (#1113), which has no
 * overflow container, chats section or all-conversations list for the packaged
 * anchors to find. The place is derived from the conversation rows alone: their
 * list is the nearest element holding every row, and the panel sits just above
 * it, as "above-recents" sits above the chats section on the Angular page.
 *
 * Packaged selectors only, so an online profile can never widen it, and only
 * while no overflow container exists at all. Any doubt keeps the floating panel:
 * a wrong guess must never break Gemini's own sidebar or put folders somewhere odd.
 */
import { getBundledGeminiSelectorView, getGeminiSelectorView } from '@/core/gemini/selectors';
import { geminiSidebarSelector } from '@/core/gemini/sidebar/queries';

const OUR_UI = '.gv-folder-container, [data-gv-shadow-surface]';
const UNREACHABLE = '[aria-hidden="true"], [inert]';
/** The packaged sidenav host (`bard-sidenav`) and open-sidebar marker; never an online profile. */
const packaged = (key: 'sidebar.host' | 'sidebar.openHost' | 'sidebar.row') =>
  geminiSidebarSelector(key, getBundledGeminiSelectorView());

/** Why no derived mount was taken: closed words, safe for the site check report. */
export type DerivedMountReason =
  | 'overflow-present'
  | 'no-sidenav'
  | 'no-rows'
  | 'rows-outside-sidenav'
  | 'single-row'
  | 'list-hidden'
  | 'list-is-sidenav'
  | 'list-in-row';

export interface DerivedSidebarRead {
  /** The panel goes into `anchor.parentElement`, just before `anchor` (the list). */
  readonly mount: { readonly sidebar: HTMLElement; readonly anchor: HTMLElement } | null;
  readonly reason: DerivedMountReason | null;
  readonly sidenav: HTMLElement | null;
  /** Gemini's conversation rows on the page, outside Voyager's own UI. */
  readonly rows: readonly HTMLElement[];
  readonly visibleRows: readonly HTMLElement[];
  /** The rows' derived list, when there was one to judge. */
  readonly list: HTMLElement | null;
}

export function isLaidOut(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function overflowPresent(doc: Document): boolean {
  const selectors = new Set([
    geminiSidebarSelector('sidebar.overflow', getBundledGeminiSelectorView()),
    geminiSidebarSelector('sidebar.overflow', getGeminiSelectorView()),
  ]);
  return [...selectors].some((selector) => doc.querySelector(selector) !== null);
}

/** Gemini's conversation rows, by the packaged row selector, outside Voyager's own UI. */
export function readPackagedRows(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(packaged('sidebar.row'))).filter(
    (row) => !row.closest(OUR_UI),
  );
}

/** The sidenav holding Gemini's rows: the first one with a row, else the first one. */
export function findDerivedSidenav(doc: Document): HTMLElement | null {
  const sidenavs = Array.from(doc.querySelectorAll<HTMLElement>(packaged('sidebar.host')));
  return sidenavs.find((sidenav) => readPackagedRows(sidenav).length > 0) ?? sidenavs[0] ?? null;
}

/** The nearest element holding every row in `rows` (at least two). */
function commonAncestor(rows: readonly HTMLElement[]): HTMLElement | null {
  let candidate = rows[0].parentElement;
  while (candidate && !rows.every((row) => candidate!.contains(row))) {
    candidate = candidate.parentElement;
  }
  return candidate;
}

/**
 * Read the derived mount. With the sidebar open only laid-out rows count and the
 * list must be laid out; a closed sidebar lays nothing out, so there every row
 * counts and the panel stays hidden with the sidebar, as it does on the Angular page.
 */
export function readDerivedSidebarMount(doc: Document = document): DerivedSidebarRead {
  const sidenav = findDerivedSidenav(doc);
  const rows = readPackagedRows(doc);
  const visibleRows = rows.filter(isLaidOut);
  const result = (
    reason: DerivedMountReason | null,
    list: HTMLElement | null = null,
  ): DerivedSidebarRead => ({
    mount: reason === null && sidenav && list ? { sidebar: sidenav, anchor: list } : null,
    reason,
    sidenav,
    rows,
    visibleRows,
    list,
  });
  if (overflowPresent(doc)) return result('overflow-present');
  if (!sidenav) return result('no-sidenav');
  const open = doc.querySelector(packaged('sidebar.openHost')) !== null;
  const counted = open ? visibleRows : rows;
  if (counted.length === 0) return result('no-rows');
  if (counted.some((row) => !sidenav.contains(row))) return result('rows-outside-sidenav');
  // One row's parent may be that row's own wrapper inside the list, not the list.
  if (counted.length === 1) return result('single-row', counted[0].parentElement);
  const list = commonAncestor(counted);
  if (!list || list === sidenav || !sidenav.contains(list)) return result('list-is-sidenav', list);
  if (list.closest(packaged('sidebar.row'))) {
    return result('list-in-row', list);
  }
  // A laid-out list can still be a pane kept out of reach (a preserved view); never mount there.
  if (open && (!isLaidOut(list) || list.closest(UNREACHABLE) !== null)) {
    return result('list-hidden', list);
  }
  return result(null, list);
}

/** The sidenav as the folders' native root while its rows have no overflow container. */
export function findDerivedSidebarRoot(doc: Document = document): HTMLElement | null {
  if (overflowPresent(doc)) return null;
  const sidenav = findDerivedSidenav(doc);
  return sidenav && readPackagedRows(sidenav).length > 0 ? sidenav : null;
}

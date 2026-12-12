/**
 * The rows and skeleton both menu snapshots (#1113) take of an open menu:
 * roles, enumerated ARIA values, counts and a class-free skeleton. No text,
 * label, title or id value is read.
 */
import { type DiagnosticContribution, formatHistogram } from '@/core/services/siteCheckDiagnostics';
import { buildSkeleton } from '@/features/plugins/verbs/siteCheck/skeleton';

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

export function roleWord(element: Element): string {
  const role = element.getAttribute('role');
  return role === null ? 'none' : ROLE.test(role) ? role : 'other';
}

/**
 * Rows, in order: rows by role, aria-haspopup values, row aria-checked,
 * groups, items selector matches, stars in menu; and the skeleton.
 */
export function describeMenuTarget(
  target: HTMLElement,
  itemSelector: string,
  star: string,
): DiagnosticContribution {
  const roles = Array.from(target.querySelectorAll('[role]'), roleWord);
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
      { key: 'rows by role', value: formatHistogram(roles, 8) },
      { key: 'aria-haspopup values', value: formatHistogram(popups) },
      { key: 'row aria-checked', value: formatHistogram(checked) },
      { key: 'groups', value: target.querySelectorAll('[role="group"]').length },
      { key: 'items selector matches', value: target.querySelectorAll(itemSelector).length },
      { key: 'stars in menu', value: target.querySelectorAll(star).length },
    ],
    structure: skeleton.lines,
    structureTruncated: skeleton.truncated,
  };
}

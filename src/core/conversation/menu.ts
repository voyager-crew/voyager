import { isRendered, isVoyagerUiElement } from '@/core/utils/renderedElements';

function available(element: Element): boolean {
  return (
    isRendered(element) &&
    !isVoyagerUiElement(element) &&
    !element.closest('[inert], [data-gv-plugin], [data-gv-layer]')
  );
}

export function menuLabelIds(menu: Element): string[] {
  return (menu.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
}

function controlIds(element: Element): string[] {
  return ['aria-controls', 'aria-owns'].flatMap((attribute) =>
    (element.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean),
  );
}

/**
 * Portals may link a trigger to any wrapper around a menu. Check labels
 * and reverse links together, sharing one id lookup per synchronous read.
 */
export function createMenuConflictCheck(trigger: Element, triggerSelector: string) {
  const doc = trigger.ownerDocument;
  let targets: Set<string> | undefined;
  return (menu: Element): boolean => {
    for (let node: Element | null = menu; node && node !== doc.body; node = node.parentElement) {
      // An inline submenu shares the outer menu with its own trigger.
      if (node.contains(trigger)) break;
      for (const id of menuLabelIds(node)) {
        const label = doc.getElementById(id);
        if (label !== trigger && label?.matches(triggerSelector)) return true;
      }
      if (!node.id) continue;
      if (!targets) {
        targets = new Set();
        for (const other of doc.querySelectorAll('[aria-controls], [aria-owns]')) {
          if (other === trigger) continue;
          for (const id of controlIds(other)) targets.add(id);
        }
      }
      if (targets.has(node.id)) return true;
    }
    return false;
  };
}

/** Undefined means no explicit link. Null means an unsafe or ambiguous link. */
export function controlledMenuTarget(trigger: Element): HTMLElement | null | undefined {
  if (!available(trigger) || trigger.matches(':disabled, [aria-disabled="true"]')) return null;

  const ids = new Set(controlIds(trigger));
  if (ids.size === 0) return undefined;
  if (ids.size !== 1) return null;
  const [id] = ids;
  const doc = trigger.ownerDocument;
  const owner = doc.getElementById(id);
  return owner && owner !== doc.body && owner !== doc.documentElement && available(owner)
    ? owner
    : null;
}

/** Portals need a positive link to their trigger. A nearby open menu may belong to another row. */
export function readOwnedMenu(
  trigger: Element,
  spec?: { readonly menu: string; readonly open: string },
): HTMLElement | null {
  // A press-open portal can leave aria-expanded=false while its menu is open.
  if (spec?.open !== 'press' && trigger.getAttribute('aria-expanded') === 'false') return null;
  const owner = controlledMenuTarget(trigger);
  if (owner === null || (!owner && !trigger.id)) return null;

  let match: HTMLElement | null = null;
  for (const menu of trigger.ownerDocument.querySelectorAll<HTMLElement>(
    spec?.menu ?? '[role="menu"], [role="listbox"]',
  )) {
    const labels = menuLabelIds(menu);
    const labelled = !!trigger.id && labels.includes(trigger.id);
    if (spec && !labelled) continue;
    if (owner ? !owner.contains(menu) : !labelled) continue;
    if (labels.length && trigger.id && !labelled) continue;
    if (!available(menu)) continue;
    if (match) return null;
    match = menu;
  }
  return match;
}

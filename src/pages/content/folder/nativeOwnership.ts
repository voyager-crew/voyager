import { hasVoyagerOwner } from '@/core/gemini/composer/voyagerOwner';

/**
 * Whose control a node is. Native menu and dialog actions click only Gemini's
 * own controls, so Voyager's islands are excluded by how Voyager marks them
 * (`data-gv-*` hosts, `gv-` roots, shadow surfaces), not by a list of classes.
 */

const SHADOW_SURFACE = '[data-gv-shadow-surface]';
const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';

/** Whether `node` sits inside a Voyager-mounted host; `boundary` stops the walk (e.g. a native panel). */
export function isVoyagerOwned(node: Element, boundary?: Element): boolean {
  let current: Element | null = node;
  while (current) {
    if (hasVoyagerOwner(current, boundary)) return true;
    if (!boundary && current.closest(SHADOW_SURFACE)) return true;
    const root = current.getRootNode();
    current = !boundary && root instanceof ShadowRoot ? root.host : null;
  }
  return false;
}

export function isVisibleElement(el: HTMLElement | null | undefined): el is HTMLElement {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    style.opacity !== '0' &&
    el.offsetParent !== null
  );
}

/** Every mounted `role="dialog"` / `role="alertdialog"` that is not Voyager's. */
export function nativeDialogs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(DIALOG_SELECTOR)).filter(
    (dialog) => !isVoyagerOwned(dialog),
  );
}

/** A native dialog that is actually open: shown and not one of Voyager's own panels. */
export function hasOpenNativeDialog(): boolean {
  return nativeDialogs().some((dialog) => isVisibleElement(dialog));
}

/** The dialogs mounted now, so a later lookup accepts only one that appears afterwards. */
export function snapshotDialogs(): Set<HTMLElement> {
  return new Set(document.querySelectorAll<HTMLElement>(DIALOG_SELECTOR));
}

/** The one native dialog mounted after `before`, or null when none or several did. */
export function newNativeDialog(before: ReadonlySet<HTMLElement>): HTMLElement | null {
  const fresh = nativeDialogs().filter(
    (dialog) => !before.has(dialog) && !dialog.parentElement?.closest(DIALOG_SELECTOR),
  );
  return fresh.length === 1 ? fresh[0] : null;
}

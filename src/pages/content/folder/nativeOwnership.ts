import { hasVoyagerOwner } from '@/core/gemini/composer/voyagerOwner';

/**
 * Whose control a node is. Native menu and dialog actions click only Gemini's
 * own controls, so Voyager's islands are excluded by how Voyager marks them
 * (`data-gv-*` hosts, `gv-` roots, shadow surfaces), not by a list of classes.
 */

const SHADOW_SURFACE = '[data-gv-shadow-surface]';
const DIALOG_SELECTOR = 'dialog[open], [role="dialog"], [role="alertdialog"]';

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

/** Every mounted native dialog (`dialog[open]`, `role="dialog"`, `role="alertdialog"`). */
export function nativeDialogs(doc: Document = document): HTMLElement[] {
  return Array.from(doc.querySelectorAll<HTMLElement>(DIALOG_SELECTOR)).filter(
    (dialog) => !isVoyagerOwned(dialog),
  );
}

/**
 * Whether a dialog surface is shown. Base UI positions its popups `fixed`, whose
 * `offsetParent` is always null, so prefer `checkVisibility` where it exists.
 */
export function isShownDialog(el: HTMLElement): boolean {
  if (typeof el.checkVisibility === 'function') {
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  return el.offsetParent !== null || style.position === 'fixed';
}

/** A native dialog that is actually open: shown and not one of Voyager's own panels. */
export function hasOpenNativeDialog(): boolean {
  return nativeDialogs().some((dialog) => isShownDialog(dialog));
}

/**
 * The dialogs shown now. A dialog mounted hidden and revealed later is not in
 * it, so a later lookup can accept a dialog Gemini reveals after the click.
 */
export function snapshotDialogs(): Set<HTMLElement> {
  return new Set(
    Array.from(document.querySelectorAll<HTMLElement>(DIALOG_SELECTOR)).filter(isShownDialog),
  );
}

/** The one shown native dialog that was not shown at `before`, or null when none or several. */
export function newNativeDialog(before: ReadonlySet<HTMLElement>): HTMLElement | null {
  const fresh = nativeDialogs().filter(
    (dialog) =>
      !before.has(dialog) &&
      !dialog.parentElement?.closest(DIALOG_SELECTOR) &&
      isShownDialog(dialog),
  );
  return fresh.length === 1 ? fresh[0] : null;
}

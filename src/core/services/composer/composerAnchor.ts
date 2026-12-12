/**
 * Where Voyager hangs a small tag just above a site's composer (the counter
 * badge, the new-chat folder chip): the composer root, or the nearest ancestor
 * that does not clip what sits above it, made the tag's containing block.
 */
import { nativeDomDecorations } from '@/core/services/NativeDomDecorationService';

/** Each feature ships the same rule so either may be disabled first. */
export const COMPOSER_ANCHOR_CLASS = 'gv-composer-anchor';
export const COMPOSER_ANCHOR_CSS = `.${COMPOSER_ANCHOR_CLASS} { position: relative !important; }`;
const originallyClassless = new WeakSet<HTMLElement>();

/** A root with one of these positions already contains the tag without Voyager's class. */
const POSITIONED = /^(relative|absolute|fixed|sticky)$/;

function clips(style: CSSStyleDeclaration): boolean {
  return [style.overflow, style.overflowX, style.overflowY].some(
    (value) => value !== '' && value !== 'visible',
  );
}

/**
 * The root, or the parent of the outermost ancestor that would clip a tag drawn `clearancePx`
 * above the root: DeepSeek's composer root sits inside a rounded card with `overflow: hidden`.
 */
export function unclippedAnchor(
  root: HTMLElement,
  view: Window,
  clearancePx: number,
): HTMLElement | null {
  const tagTop = root.getBoundingClientRect().top - clearancePx;
  let anchor = root;
  for (
    let node: HTMLElement | null = root;
    node && node !== root.ownerDocument.body;
    node = node.parentElement
  ) {
    const style = view.getComputedStyle(node);
    // A display:contents wrapper cannot be the containing block of an absolute badge.
    if (
      node.parentElement &&
      ((node === anchor && style.display === 'contents') ||
        (clips(style) && node.getBoundingClientRect().top > tagTop))
    )
      anchor = node.parentElement;
  }
  // The tag sits above its anchor. Never reposition the page to put it far above the editor.
  if (
    anchor === root.ownerDocument.body ||
    (anchor !== root && anchor.getBoundingClientRect().top < tagTop)
  )
    return null;
  return anchor;
}

/** The composer root `field` sits in: `composerRoot` when it matches, else the field's parent. */
export function composerRootOf(
  field: HTMLElement | null,
  composerRoot: string | undefined,
): HTMLElement | null {
  return (
    (field && composerRoot ? field.closest<HTMLElement>(composerRoot) : null) ??
    field?.parentElement ??
    null
  );
}

export interface AnchorPosition {
  /** React rewrites a root's className on its own updates; puts the class back. */
  reapply(): void;
  /** Takes only Voyager's class off: the host may have changed its own classes since. */
  release(): void;
}

/**
 * Makes a static anchor a containing block. A root that already
 * positions itself keeps its own value, so the host's absolutely placed
 * children stay where they were. `owner` records the class as a decoration of
 * a native element, so the page's own content is not taken for Voyager UI.
 */
export function positionAnchor(anchor: HTMLElement, view: Window, owner: object): AnchorPosition {
  const className = COMPOSER_ANCHOR_CLASS;
  if (!nativeDomDecorations.has(anchor, className)) {
    if (POSITIONED.test(view.getComputedStyle(anchor).position)) {
      return { reapply: () => {}, release: () => {} };
    }
    if (!anchor.hasAttribute('class')) originallyClassless.add(anchor);
  }
  nativeDomDecorations.acquire(anchor, className, owner);
  anchor.classList.add(className);
  return {
    reapply: () => anchor.classList.add(className),
    release: () => {
      nativeDomDecorations.release(anchor, className, owner);
      if (nativeDomDecorations.has(anchor, className)) return;
      anchor.classList.remove(className);
      if (originallyClassless.delete(anchor) && anchor.classList.length === 0)
        anchor.removeAttribute('class');
    },
  };
}

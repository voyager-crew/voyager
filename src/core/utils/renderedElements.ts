export function queryAll<T extends Element>(root: ParentNode, selector: string): T[] {
  try {
    return Array.from(root.querySelectorAll<T>(selector));
  } catch {
    return [];
  }
}

export function isRenderedNode(node: Element): boolean {
  return node.getAttribute('aria-hidden') !== 'true' && isDisplayedNode(node);
}

export function isDisplayedNode(node: Element): boolean {
  if (node.hasAttribute('hidden')) return false;
  // A visible box is a fast positive proof. Unboxed nodes (display: contents)
  // and browsers without checkVisibility still need the computed style.
  if (node.checkVisibility?.({ checkVisibilityCSS: true })) return true;
  const style = node.ownerDocument.defaultView?.getComputedStyle(node);
  return (
    style?.display !== 'none' && style?.visibility !== 'hidden' && style?.visibility !== 'collapse'
  );
}

/** Whether an element is connected and not hidden by `hidden`, `aria-hidden`, or CSS display/visibility. */
export function isRendered(element: Element): boolean {
  if (!element.isConnected) return false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (!isRenderedNode(node)) return false;
  }
  return true;
}

/**
 * Whether an element is rendered AND has non-zero layout dimensions when real
 * browser layout is active (preserves jsdom tests where all rects are 0x0).
 */
export function isVisuallyVisible(element: Element): boolean {
  if (!isRendered(element)) return false;
  const docWidth = element.ownerDocument.documentElement?.getBoundingClientRect().width ?? 0;
  if (docWidth <= 0) return true;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

const VOYAGER_UI_SELECTOR =
  '#gv-pm-panel, .gv-pm-panel, .gv-panel, [data-gv-panel], [class*="gv-pm-"]';

/**
 * Whether an element belongs to Voyager's own injected UI overlay/panel.
 * `isNativeDecoration` exempts a `gv-` class Voyager put on a native element
 * (such as Input Collapse's marker on the composer), which stays native.
 */
export function isVoyagerUiElement(
  element: Element,
  isNativeDecoration?: (node: Element, className: string) => boolean,
): boolean {
  if (element.closest(VOYAGER_UI_SELECTOR)) return true;
  const doc = element.ownerDocument;
  for (
    let node: Element | null = element;
    node && node !== doc.body && node !== doc.documentElement;
    node = node.parentElement
  ) {
    if (node.id.startsWith('gv-')) return true;
    for (const cls of node.classList) {
      if (cls.startsWith('gv-') && !isNativeDecoration?.(node, cls)) return true;
    }
  }
  return false;
}

/**
 * A check for one pass over the DOM: ancestors already decided are cached, so
 * many turns of one thread cost one walk up the tree.
 */
export function renderedCheck(
  // A site's stylesheet can override the HTML hidden attribute. The default follows display.
  visible: (node: Element) => boolean = (node) =>
    node.checkVisibility?.() ||
    node.ownerDocument.defaultView?.getComputedStyle(node).display !== 'none',
): (element: Element) => boolean {
  const known = new Map<Element, boolean>();
  return (element) => {
    if (!element.isConnected) return false;
    const path: Element[] = [];
    let rendered = true;
    for (let node: Element | null = element; node; node = node.parentElement) {
      const cached = known.get(node);
      if (cached !== undefined) {
        rendered = cached;
        break;
      }
      path.push(node);
      if (!visible(node)) {
        rendered = false;
        break;
      }
    }
    // Every node on the path sits under the node that decided.
    for (const node of path) known.set(node, rendered);
    return rendered;
  };
}

const HIDDEN_STYLE = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\b/i;

/** Whether an attribute mutation shows or hides its target. */
export function togglesVisibility(record: MutationRecord): boolean {
  const target = record.target;
  if (record.type !== 'attributes' || !(target instanceof Element)) return false;
  if (record.attributeName === 'aria-hidden') {
    return (record.oldValue === 'true') !== (target.getAttribute('aria-hidden') === 'true');
  }
  if (record.attributeName === 'hidden') {
    return (record.oldValue !== null) !== target.hasAttribute('hidden');
  }
  if (record.attributeName === 'style') {
    const was = HIDDEN_STYLE.test(record.oldValue ?? '');
    return was !== HIDDEN_STYLE.test(target.getAttribute('style') ?? '');
  }
  return false;
}

/**
 * Shared DOM, text, and hashing utilities for Google AI Local Bridge sites.
 */

export function queryAll<T extends Element>(root: ParentNode, selector: string): T[] {
  try {
    return Array.from(root.querySelectorAll<T>(selector));
  } catch {
    return [];
  }
}

/** Whether an element is connected and not hidden by `hidden`, `aria-hidden`, or CSS display/visibility. */
export function isRendered(element: Element): boolean {
  if (!element.isConnected) return false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return false;
    const style = element.ownerDocument.defaultView?.getComputedStyle(node);
    if (
      style?.display === 'none' ||
      style?.visibility === 'hidden' ||
      style?.visibility === 'collapse'
    ) {
      return false;
    }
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

/** Whether an element belongs to Voyager's own injected UI overlay/panel. */
export function isVoyagerUiElement(element: Element): boolean {
  if (element.closest(VOYAGER_UI_SELECTOR)) return true;
  const doc = element.ownerDocument;
  for (
    let node: Element | null = element;
    node && node !== doc.body && node !== doc.documentElement;
    node = node.parentElement
  ) {
    if (node.id.startsWith('gv-')) return true;
    for (const cls of node.classList) {
      if (cls.startsWith('gv-')) return true;
    }
  }
  return false;
}

export function isEnabledButton(button: HTMLElement): boolean {
  return (
    !(button as HTMLButtonElement).disabled &&
    button.getAttribute('aria-disabled') !== 'true' &&
    !button.hasAttribute('disabled')
  );
}

/** Compare text the way an editor and thread render it (NFC, whitespace collapsed). */
export function normalizeForCompare(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Small stable non-cryptographic hash for turn change detection. */
export function hashText(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0;
  }
  return (hash >>> 0).toString(36);
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Dispatch Escape key on document/activeElement to close Angular/CDK or Material menus cleanly. */
export function pressEscape(doc: Document = document): void {
  const target = doc.activeElement ?? doc.body ?? doc.documentElement;
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }),
  );
}

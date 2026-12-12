/**
 * Shared DOM, text, and hashing utilities for Google AI Local Bridge sites.
 */

import { queryAll } from '@/core/utils/renderedElements';
export {
  isRendered,
  isVisuallyVisible,
  isVoyagerUiElement,
  queryAll,
} from '@/core/utils/renderedElements';

export function isEnabledButton(button: HTMLElement): boolean {
  return (
    !(button as HTMLButtonElement).disabled &&
    button.getAttribute('aria-disabled') !== 'true' &&
    !button.hasAttribute('disabled')
  );
}

export { normalizeForCompare } from '@/core/utils/visibleText';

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

const PAGE_URL_ATTRIBUTES = [
  'src',
  'href',
  'data-full-size-image-uri',
  'data-hd-src',
  'data-full-size-url',
] as const;

/** Whether the page shows `url` as a media or link address, as written or resolved. */
export function pageShowsUrl(url: string, doc: Document = document): boolean {
  for (const attribute of PAGE_URL_ATTRIBUTES) {
    for (const element of queryAll<Element>(doc, `[${attribute}]`)) {
      const raw = element.getAttribute(attribute)?.trim();
      if (!raw) continue;
      if (raw === url) return true;
      try {
        if (new URL(raw, doc.baseURI).href === url) return true;
      } catch {
        // Not a URL; keep looking.
      }
    }
  }
  return false;
}

/**
 * The address a download fetches: the one the page shows for the candidate.
 * The caller's `href` counts only when the page shows that exact address, so
 * a paired CLI can never make Voyager fetch a URL of its own choosing with
 * the person's cookies.
 */
export function pageCandidateHref(
  callerHref: string | undefined,
  pageHref: string | null | undefined,
): string | null {
  if (callerHref && callerHref !== pageHref && pageShowsUrl(callerHref)) return callerHref;
  return pageHref || null;
}

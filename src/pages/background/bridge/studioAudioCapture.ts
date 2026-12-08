/**
 * NotebookLM Studio audio downloads. A Studio audio card has no `<audio>` element
 * and no link: its menu's Download item calls `window.open` with the file's
 * address. The content side opens that one card's menu under its lease and marks
 * the menu's Download item with a random nonce; this clicks only the marked item
 * in the page's MAIN world and keeps the NotebookLM media address the click opens.
 *
 * Any other `window.open` call passes through untouched. Capture stops as soon as
 * the content side removes the mark (the op ended or was cancelled) or the time
 * runs out, and `window.open` is restored either way.
 */
import { STUDIO_CAPTURE_ATTR, STUDIO_CAPTURE_NONCE_RE } from '@/features/bridge/runtimeMessages';

/** The only addresses a Studio audio card's Download item is expected to open. */
const NOTEBOOKLM_STUDIO_MEDIA_SOURCE = '^https://lh3\\.googleusercontent\\.com/notebooklm/';
const NOTEBOOKLM_STUDIO_MEDIA_RE = new RegExp(NOTEBOOKLM_STUDIO_MEDIA_SOURCE);

export function isNotebookLmStudioMediaUrl(raw: string): boolean {
  return NOTEBOOKLM_STUDIO_MEDIA_RE.test(raw);
}

export type StudioCaptureResult =
  | { readonly kind: 'captured'; readonly url: string }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'not-opened' };

/** Runs in the page's MAIN world; it must stay self-contained. */
async function clickMarkedItemAndCapture(
  attr: string,
  nonce: string,
  timeoutMs: number,
  mediaSource: string,
): Promise<string | null> {
  const marked = Array.from(document.querySelectorAll<HTMLElement>(`[${attr}]`)).filter(
    (el) => el.getAttribute(attr) === nonce,
  );
  if (marked.length !== 1) return null;
  const item = marked[0];
  const media = new RegExp(mediaSource);
  const stillMarked = (): boolean => item.isConnected && item.getAttribute(attr) === nonce;

  const original = window.open;
  let settle: (value: string | null) => void = () => undefined;
  const done = new Promise<string | null>((resolve) => {
    settle = resolve;
  });
  const hook = function (this: Window, ...args: Parameters<typeof window.open>) {
    const [target] = args;
    const href = target === undefined ? '' : String(target);
    if (stillMarked() && media.test(href)) {
      settle(href);
      return null;
    }
    return original.apply(this, args);
  } as typeof window.open;

  const observer = new MutationObserver(() => {
    if (!stillMarked()) settle(null);
  });
  const timer = setTimeout(() => settle(null), timeoutMs);
  window.open = hook;
  try {
    observer.observe(item, { attributes: true, attributeFilter: [attr] });
    item.click();
    return await done;
  } finally {
    clearTimeout(timer);
    observer.disconnect();
    if (window.open === hook) window.open = original;
  }
}

/**
 * Click the Download item marked with `nonce` in `tabId` and return the NotebookLM
 * media address it opens. `timeoutMs` bounds the wait; the caller also races its
 * own deadline, since a hidden tab may run timers late.
 */
export async function captureStudioDownloadUrl(
  tabId: number,
  nonce: string,
  timeoutMs: number,
): Promise<StudioCaptureResult> {
  if (!STUDIO_CAPTURE_NONCE_RE.test(nonce) || timeoutMs <= 0) return { kind: 'not-opened' };
  const exec = globalThis.chrome?.scripting?.executeScript;
  if (!exec) return { kind: 'unavailable' };
  let result: unknown;
  try {
    const [injection] = await exec({
      target: { tabId },
      world: 'MAIN',
      args: [STUDIO_CAPTURE_ATTR, nonce, Math.floor(timeoutMs), NOTEBOOKLM_STUDIO_MEDIA_SOURCE],
      func: clickMarkedItemAndCapture,
    });
    result = injection?.result;
  } catch {
    return { kind: 'unavailable' };
  }
  return typeof result === 'string' && isNotebookLmStudioMediaUrl(result)
    ? { kind: 'captured', url: result }
    : { kind: 'not-opened' };
}

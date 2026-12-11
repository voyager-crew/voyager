import { getTranslationSyncUnsafe } from '@/utils/i18n';

/** Timing and polling shared by the native menu, item and confirm steps. */

export const NATIVE_ACTION_TIMING = {
  MENU_APPEAR_DELAY: 300,
  DIALOG_APPEAR_DELAY: 300,
  DELETION_COMPLETE_DELAY: 500,
  MAX_BUTTON_WAIT_TIME: 3000,
  BUTTON_CHECK_INTERVAL: 100,
} as const;

const DELETE_ICON_NAMES = ['delete', 'delete_forever', 'delete_outline'];

/** A button to click and the debug line that reports how it was found. */
export interface FoundButton {
  button: HTMLElement;
  log: unknown[];
}

/** `lost`: the popup or dialog the action was bound to went away or changed owner. */
export type PollOutcome = 'clicked' | 'stale' | 'timeout' | 'lost';

/** What one look returns: a button, nothing yet, or that the bound popup is gone. */
export type FindResult = FoundButton | null | 'lost';

export function menuDebug(level: 'log' | 'warn', ...args: unknown[]): void {
  try {
    if (localStorage.getItem('gvFolderDebug') === '1') {
      console[level]('[FolderManager]', ...args);
    }
  } catch {
    // localStorage may be unavailable in private browsing.
  }
}

/** Delete/confirm labels from i18n, so no locale's wording is hardcoded. */
export function getDeleteKeywords(): string[] {
  const rawPatterns = getTranslationSyncUnsafe('batch_delete_match_patterns') || '';
  // Split on both ASCII and CJK fullwidth commas (and a couple of common
  // separators) so locales authored with `，` / `、` / `；` don't end up as
  // one giant unsplittable string.
  return rawPatterns
    .split(/[,，、；;]+/)
    .map((s: string) => s.trim().toLowerCase())
    .filter((s: string) => s.length > 0);
}

/** A short label equal to, or containing, a delete keyword. */
export function matchesDeleteKeyword(text: string, keywords = getDeleteKeywords()): boolean {
  return keywords.some(
    (keyword) => text === keyword || (text.includes(keyword) && text.length < 20),
  );
}

export function isDeleteIconName(name: string | null | undefined): boolean {
  return !!name && DELETE_ICON_NAMES.includes(name);
}

/** Icon glyph names inside Angular `mat-icon` or Base UI `span[aria-hidden="true"]` items. */
export function extractMenuItemIconNames(item: HTMLElement): string[] {
  const names: string[] = [];
  for (const icon of item.querySelectorAll('mat-icon, .material-icons')) {
    const candidates = [
      icon.getAttribute('fonticon'),
      icon.getAttribute('data-mat-icon-name'),
      icon.textContent,
    ];
    for (const raw of candidates) {
      const normalized = raw?.trim().toLowerCase();
      if (normalized) names.push(normalized);
    }
  }
  for (const span of item.querySelectorAll<HTMLElement>('span[aria-hidden="true"]')) {
    if (span.children.length !== 0) continue;
    const text = span.textContent?.trim().toLowerCase() ?? '';
    if (/^[a-z0-9_]+$/.test(text)) names.push(text);
  }
  return names;
}

/** Visible label text of a menu item, excluding decorative icon ligatures and SVGs. */
export function extractMenuItemVisibleText(item: HTMLElement): string {
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  let current: Node | null = walker.nextNode();
  while (current) {
    const trimmed = current.textContent?.trim() ?? '';
    if (trimmed) {
      const parent = current.parentElement;
      const inIgnored =
        parent?.closest('svg, mat-icon, .material-icons, [aria-hidden="true"], style, script') !==
        null;
      if (!inIgnored) parts.push(trimmed);
    }
    current = walker.nextNode();
  }
  return parts.length > 0 ? parts.join(' ') : item.textContent?.trim() || '';
}

/** Waits `ms`, or less when `signal` aborts. */
export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const finish = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = window.setTimeout(finish, ms);
    signal?.addEventListener('abort', finish, { once: true });
  });
}

/** Watches DOM mutations and polls `find` until it returns a button, then clicks it. */
export async function clickWhenFound(
  find: () => FindResult,
  isCurrent: () => boolean,
  signal?: AbortSignal,
  onMiss?: () => void,
): Promise<PollOutcome> {
  const tryClick = (): PollOutcome | null => {
    if (!isCurrent()) return 'stale';
    const found = find();
    if (found === 'lost') return 'lost';
    if (!found) return null;
    found.button.click();
    menuDebug('log', ...found.log);
    return 'clicked';
  };

  const immediate = tryClick();
  if (immediate) return immediate;
  onMiss?.();
  if (signal?.aborted) return isCurrent() ? 'timeout' : 'stale';

  const step = NATIVE_ACTION_TIMING.BUTTON_CHECK_INTERVAL;
  const maxWait = NATIVE_ACTION_TIMING.MAX_BUTTON_WAIT_TIME;

  return new Promise<PollOutcome>((resolve) => {
    let settled = false;
    let elapsed = 0;
    let timer: number | null = null;
    const finish = (outcome: PollOutcome) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(outcome);
    };
    const check = () => {
      const outcome = tryClick();
      if (outcome) finish(outcome);
    };
    const onAbort = () => finish(isCurrent() ? 'timeout' : 'stale');
    const observer = new MutationObserver(check);
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'hidden', 'data-open', 'aria-expanded'],
      });
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    const scheduleNext = () => {
      timer = window.setTimeout(() => {
        timer = null;
        elapsed += step;
        const outcome = tryClick();
        if (outcome) {
          finish(outcome);
          return;
        }
        if (elapsed >= maxWait) {
          finish('timeout');
          return;
        }
        onMiss?.();
        scheduleNext();
      }, step);
    };
    scheduleNext();
  });
}

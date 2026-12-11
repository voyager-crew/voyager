import { getTranslationSyncUnsafe } from '@/utils/i18n';

import { getMenuPanels, isSelfContainedRoleMenu } from '../export/menuTargets';

/**
 * Drives Gemini's own conversation menu and delete dialog the way a user does:
 * open the ⋮ menu, find Rename or Delete, confirm. Stateless; a caller passes
 * `isCurrent` so a long wait stops once its action no longer applies.
 */

export const NATIVE_ACTION_TIMING = {
  MENU_APPEAR_DELAY: 300,
  DIALOG_APPEAR_DELAY: 300,
  DELETION_COMPLETE_DELAY: 500,
  MAX_BUTTON_WAIT_TIME: 3000,
  BUTTON_CHECK_INTERVAL: 100,
} as const;

const MORE_BUTTON_SELECTOR = '[data-test-id="actions-menu-button"]';
const DELETE_ICON_NAMES = ['delete', 'delete_forever', 'delete_outline'];
const RENAME_ICON_NAMES = ['edit', 'edit_square', 'drive_file_rename_outline', 'stylus'];
const RENAME_FALLBACK_LABELS = [
  'rename',
  '重新命名',
  '重命名',
  '名前を変更',
  '이름 바꾸기',
  'renombrar',
  'cambiar nombre',
  'renommer',
  'renomear',
  'umbenennen',
  'rinomina',
  'переименовать',
  'إعادة تسمية',
];
const VOYAGER_MENU_ITEM_SELECTOR =
  '.gv-export-conversation-menu-btn, .gv-export-response-menu-btn, .gv-export-report-menu-btn, .gv-move-to-folder-btn';
const VOYAGER_DIALOG_ANCESTOR_SELECTOR = '.gv-folder-dialog-overlay, [data-gv-shadow-surface]';

/** A button to click and the debug line that reports how it was found. */
interface FoundButton {
  button: HTMLElement;
  log: unknown[];
}

type PollOutcome = 'clicked' | 'stale' | 'timeout';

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

function getRenameKeywords(): string[] {
  const translated = getTranslationSyncUnsafe('folder_rename')?.trim().toLowerCase();
  const labels = new Set<string>(RENAME_FALLBACK_LABELS);
  if (translated && translated !== 'folder_rename') labels.add(translated);
  return Array.from(labels);
}

function collectOpenNativeMenuItems(): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  const add = (el: HTMLElement) => {
    if (el.matches(VOYAGER_MENU_ITEM_SELECTOR)) return;
    seen.add(el);
  };
  for (const panel of getMenuPanels()) {
    panel.querySelectorAll<HTMLElement>('[role="menuitem"], button').forEach(add);
  }
  return Array.from(seen);
}

function isVisibleElement(el: HTMLElement): boolean {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    style.opacity !== '0' &&
    el.offsetParent !== null
  );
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

export function clickBackdropToCloseMenu(): void {
  const backdrop = document.querySelector('.cdk-overlay-backdrop') as HTMLElement | null;
  if (backdrop) {
    backdrop.click();
    menuDebug('log', 'Clicked backdrop to close menu');
    return;
  }

  for (const panel of getMenuPanels()) {
    if (!isSelfContainedRoleMenu(panel)) continue;
    panel.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    if (panel.isConnected && panel.hasAttribute('data-open')) {
      const PointerCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
      document.body.dispatchEvent(
        new PointerCtor('pointerdown', { bubbles: true, cancelable: true }),
      );
    }
    menuDebug('log', 'Dispatched Escape to close Base UI menu');
  }
}

/** Whether any Base UI self-contained menu panel is currently mounted in the DOM. */
export function hasOpenBaseUiMenu(): boolean {
  return getMenuPanels().some((panel) => isSelfContainedRoleMenu(panel));
}

/**
 * Waits until currently mounted Base UI menu panels disconnect (capped at `timeoutMs`),
 * so hiding a conversation row never pulls a closing menu's anchor to `(0, 0)`.
 */
export function waitForBaseUiMenusToClose(timeoutMs = 350): Promise<void> {
  const openPanels = getMenuPanels().filter((panel) => isSelfContainedRoleMenu(panel));
  if (openPanels.length === 0) return Promise.resolve();

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(timer);
      resolve();
    };
    const observer = new MutationObserver(() => {
      if (openPanels.every((panel) => !panel.isConnected)) finish();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(finish, timeoutMs);
  });
}

/** Watches DOM mutations and polls `find` until it returns a button, then clicks it. */
async function clickWhenFound(
  find: () => FoundButton | null,
  isCurrent: () => boolean,
  signal?: AbortSignal,
  onMiss?: () => void,
): Promise<PollOutcome> {
  const tryClick = (): PollOutcome | null => {
    if (!isCurrent()) return 'stale';
    const found = find();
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
        attributeFilter: ['style', 'class', 'hidden', 'data-open'],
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

/**
 * The ⋮ button of a native conversation row. In Gemini's lr26 layout it is
 * rendered inside the row host; the sibling-container and `<li>` lookups serve
 * older layouts.
 */
function locateMoreButton(conversationEl: HTMLElement): HTMLElement | null {
  const inside = conversationEl.querySelector<HTMLElement>(MORE_BUTTON_SELECTOR);
  if (inside) return inside;

  const actionsContainer = conversationEl.parentElement?.querySelector(
    '.conversation-actions-container',
  );
  const sibling = actionsContainer?.querySelector<HTMLElement>(MORE_BUTTON_SELECTOR);
  if (sibling) return sibling;

  return conversationEl.closest('li')?.querySelector<HTMLElement>(MORE_BUTTON_SELECTOR) ?? null;
}

/**
 * Gemini's rebuilt React sidebar only mounts a row's trailing ⋮ button while
 * the row is hovered/focused. Dispatch pointer/mouse hover events on the row
 * (and its link) so React renders `[data-test-id="actions-menu-button"]`.
 */
function revealRowActions(conversationEl: HTMLElement): void {
  const PointerCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  const targets: HTMLElement[] = [conversationEl];
  const link = conversationEl.querySelector<HTMLElement>('a');
  if (link) targets.push(link);
  for (const target of targets) {
    target.dispatchEvent(new PointerCtor('pointerover', { bubbles: true }));
    target.dispatchEvent(new PointerCtor('pointerenter', { bubbles: false }));
    target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    target.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    target.dispatchEvent(new PointerCtor('pointermove', { bubbles: true }));
  }
}

function waitForMoreButton(
  conversationEl: HTMLElement,
  isCurrent: () => boolean,
  signal?: AbortSignal,
): Promise<HTMLElement | null> {
  if (!isCurrent() || signal?.aborted) return Promise.resolve(null);
  const immediate = locateMoreButton(conversationEl);
  if (immediate) return Promise.resolve(immediate);

  const step = NATIVE_ACTION_TIMING.BUTTON_CHECK_INTERVAL;
  const maxWait = NATIVE_ACTION_TIMING.MAX_BUTTON_WAIT_TIME;

  return new Promise<HTMLElement | null>((resolve) => {
    let settled = false;
    let elapsed = 0;
    let timer: number | null = null;
    const finish = (button: HTMLElement | null) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(button);
    };
    const check = () => {
      if (!isCurrent()) {
        finish(null);
        return;
      }
      const found = locateMoreButton(conversationEl);
      if (found) finish(found);
    };
    const onAbort = () => finish(null);
    const observer = new MutationObserver(check);
    observer.observe(conversationEl, { childList: true, subtree: true });
    signal?.addEventListener('abort', onAbort, { once: true });

    const scheduleNext = () => {
      timer = window.setTimeout(() => {
        timer = null;
        elapsed += step;
        if (!isCurrent()) {
          finish(null);
          return;
        }
        revealRowActions(conversationEl);
        const found = locateMoreButton(conversationEl);
        if (found) {
          finish(found);
          return;
        }
        if (elapsed >= maxWait) {
          finish(null);
          return;
        }
        scheduleNext();
      }, step);
    };
    scheduleNext();
  });
}

/**
 * Finds and clicks a row's ⋮ button. The sidebar virtualizes rows, so a row
 * scrolled far away may not have mounted its trailing actions: scroll it into
 * view, reveal hover-mounted actions, and wait briefly via observer + poll.
 */
export async function clickMoreButton(
  conversationEl: HTMLElement,
  isCurrent: () => boolean,
  signal?: AbortSignal,
): Promise<HTMLElement | null> {
  if (!isCurrent()) return null;
  let moreButton = locateMoreButton(conversationEl);
  if (!moreButton) {
    if (!conversationEl.classList.contains('gv-conversation-archived-stealth')) {
      try {
        conversationEl.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      } catch {
        /* scrollIntoView may throw in some embedded contexts — ignore */
      }
    }
    revealRowActions(conversationEl);
    moreButton = await waitForMoreButton(conversationEl, isCurrent, signal);
  }

  if (!isCurrent()) return null;
  if (moreButton) {
    // Gemini's gem-nav-list-item rows put the test id on a <gem-icon-button>
    // host, while the menu trigger listens on the <button> inside it (#1157).
    const trigger = moreButton.matches('button')
      ? moreButton
      : (moreButton.querySelector<HTMLElement>('button') ?? moreButton);
    trigger.click();
    menuDebug('log', 'Clicked more button');
    return trigger;
  }
  console.warn(
    '[FolderManager] Could not locate actions-menu-button inside conversation host. ' +
      'Gemini sidebar DOM may have changed.',
    conversationEl,
  );
  return null;
}

/** The first visible menu button whose overlay icon satisfies `matches`. */
function findOverlayItemByIcon(matches: (icon: Element) => boolean): HTMLElement | null {
  const icons = document.querySelectorAll(
    '.cdk-overlay-container mat-icon, .cdk-overlay-container .material-icons',
  );
  for (const icon of icons) {
    if (!matches(icon)) continue;
    const button = icon.closest('button, [role="menuitem"]') as HTMLElement | null;
    if (button && isVisibleElement(button)) return button;
  }
  return null;
}

function findRenameButton(): FoundButton | null {
  const byTestId = document.querySelector('[data-test-id="rename-button"]') as HTMLElement | null;
  if (byTestId && isVisibleElement(byTestId)) {
    return { button: byTestId, log: ['Clicked rename button (by test-id)'] };
  }
  const byIcon = findOverlayItemByIcon((icon) => {
    const text = icon.textContent?.toLowerCase().trim() || '';
    const fontIcon = icon.getAttribute('fonticon')?.toLowerCase().trim() || '';
    return RENAME_ICON_NAMES.includes(text) || RENAME_ICON_NAMES.includes(fontIcon);
  });
  if (byIcon) {
    return { button: byIcon, log: ['Clicked rename button (by icon)'] };
  }

  const openItems = collectOpenNativeMenuItems();
  for (const item of openItems) {
    if (!isVisibleElement(item)) continue;
    if (extractMenuItemIconNames(item).some((name) => RENAME_ICON_NAMES.includes(name))) {
      return { button: item, log: ['Clicked rename button (by menu icon)'] };
    }
  }

  const keywords = getRenameKeywords();
  for (const item of openItems) {
    if (!isVisibleElement(item)) continue;
    const label = extractMenuItemVisibleText(item).toLowerCase();
    if (label && keywords.includes(label)) {
      return { button: item, log: ['Clicked rename button (by text):', label] };
    }
  }

  return null;
}

export async function waitForRenameButtonAndClick(): Promise<boolean> {
  return (await clickWhenFound(findRenameButton, () => true)) === 'clicked';
}

interface DeleteSearch {
  testIdCount: number;
  visibleTestIdCount: number;
  overlayPanes: number;
  menuPanels: number;
  menuItemTexts: string[];
}

function findDeleteByTestId(seen: DeleteSearch): FoundButton | null {
  // querySelectorAll: some layouts render hidden template copies that a single
  // match would lock onto, never advancing past an invisible match.
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('[data-test-id="delete-button"]'),
  );
  seen.testIdCount = candidates.length;
  const visible = candidates.filter((el) => isVisibleElement(el));
  seen.visibleTestIdCount = visible.length;
  // Prefer one that lives inside an open menu / overlay panel.
  const button =
    visible.find((el) => el.closest('.mat-mdc-menu-panel, .cdk-overlay-pane')) ?? visible[0];
  return button ? { button, log: ['Clicked delete button (by test-id)'] } : null;
}

function findDeleteByText(keywords: string[], seen: DeleteSearch): FoundButton | null {
  const overlayItems = Array.from(
    document.querySelectorAll<HTMLElement>(
      '.cdk-overlay-container button[role="menuitem"], ' +
        '.cdk-overlay-container [role="menuitem"], ' +
        '.mat-mdc-menu-content button, ' +
        '.mat-menu-content button',
    ),
  );
  const menuItems = Array.from(
    new Set<HTMLElement>([...overlayItems, ...collectOpenNativeMenuItems()]),
  ).filter((el) => !el.matches(VOYAGER_MENU_ITEM_SELECTOR));
  seen.menuItemTexts = menuItems.map(
    (el) =>
      extractMenuItemVisibleText(el).slice(0, 20) || el.textContent?.trim().slice(0, 20) || '',
  );
  for (const item of menuItems) {
    if (!isVisibleElement(item)) continue;
    const visibleText = extractMenuItemVisibleText(item).toLowerCase();
    const rawText = item.textContent?.toLowerCase().trim() || '';
    if (
      (visibleText && matchesDeleteKeyword(visibleText, keywords)) ||
      (rawText && matchesDeleteKeyword(rawText, keywords))
    ) {
      return { button: item, log: ['Clicked delete button (by text):', visibleText || rawText] };
    }
  }
  return null;
}

/** One look for the open menu's Delete item: by test id, by label, then by icon. */
function findDeleteMenuItem(keywords: string[], seen: DeleteSearch): FoundButton | null {
  const found = findDeleteByTestId(seen) ?? findDeleteByText(keywords, seen);
  if (found) return found;
  const byIcon = findOverlayItemByIcon(
    (icon) =>
      isDeleteIconName(icon.textContent?.toLowerCase().trim()) ||
      isDeleteIconName(icon.getAttribute('fonticon')),
  );
  if (byIcon) return { button: byIcon, log: ['Clicked delete button (by icon)'] };

  for (const item of collectOpenNativeMenuItems()) {
    if (!isVisibleElement(item)) continue;
    if (extractMenuItemIconNames(item).some((name) => isDeleteIconName(name))) {
      return { button: item, log: ['Clicked delete button (by menu icon)'] };
    }
  }
  return null;
}

/** Waits for the open menu's Delete item and clicks it. */
export async function waitForDeleteButtonAndClick(
  isCurrent: () => boolean,
  signal: AbortSignal,
): Promise<boolean> {
  const keywords = getDeleteKeywords();
  const seen: DeleteSearch = {
    testIdCount: 0,
    visibleTestIdCount: 0,
    overlayPanes: 0,
    menuPanels: 0,
    menuItemTexts: [],
  };
  const recordOverlays = () => {
    seen.overlayPanes = document.querySelectorAll('.cdk-overlay-pane').length;
    seen.menuPanels = document.querySelectorAll('.mat-mdc-menu-panel').length;
  };
  const outcome = await clickWhenFound(
    () => findDeleteMenuItem(keywords, seen),
    isCurrent,
    signal,
    recordOverlays,
  );
  if (outcome !== 'timeout') return outcome === 'clicked';

  // One compact diagnostic users can paste verbatim when reporting failures.
  console.warn(
    '[FolderManager] Batch delete diagnostics on timeout: ' +
      JSON.stringify({
        deleteButtonsFound: seen.testIdCount,
        deleteButtonsVisible: seen.visibleTestIdCount,
        overlayPanes: seen.overlayPanes,
        menuPanels: seen.menuPanels,
        menuItemTexts: seen.menuItemTexts.slice(0, 10),
        keywordsTried: keywords,
      }),
  );
  return false;
}

/** The first visible button matching `selector` whose label satisfies `matches`. */
function findLabelledButton(
  selector: string,
  matches: (text: string) => boolean,
): FoundButton | null {
  for (const button of document.querySelectorAll<HTMLElement>(selector)) {
    if (!isVisibleElement(button)) continue;
    const text = button.textContent?.toLowerCase().trim() || '';
    if (text && matches(text)) return { button, log: [text] };
  }
  return null;
}

/** A two-button dialog puts the destructive action last. */
function findLastDialogAction(): HTMLElement | null {
  const dialogActions = document.querySelector(
    '.mat-mdc-dialog-actions, .cdk-overlay-container .mat-dialog-actions',
  );
  const buttons = dialogActions?.querySelectorAll<HTMLElement>('button');
  if (buttons && buttons.length >= 2) {
    const last = buttons[buttons.length - 1];
    return isVisibleElement(last) ? last : null;
  }

  for (const dialog of document.querySelectorAll<HTMLElement>(
    '[role="dialog"], [role="alertdialog"]',
  )) {
    if (dialog.closest(VOYAGER_DIALOG_ANCESTOR_SELECTOR)) continue;
    const visible = Array.from(dialog.querySelectorAll<HTMLElement>('button')).filter((btn) =>
      isVisibleElement(btn),
    );
    if (visible.length >= 2) return visible[visible.length - 1];
  }
  return null;
}

/** One look for the delete dialog's confirm button. */
function findDeleteConfirmButton(keywords: string[]): FoundButton | null {
  const byTestId = document.querySelector(
    '[data-test-id*="confirm"], [data-test-id*="delete"]:not([data-test-id="delete-button"])',
  ) as HTMLElement;
  if (byTestId && isVisibleElement(byTestId)) {
    return { button: byTestId, log: ['Clicked confirmation button (by test-id)'] };
  }

  const primary = findLabelledButton(
    `
        .mat-mdc-dialog-container button.mat-primary,
        .mat-mdc-dialog-container button.mat-accent,
        .mat-mdc-dialog-container .mat-mdc-dialog-actions button:last-child,
        .cdk-overlay-container .mat-mdc-dialog-actions button:last-child,
        .cdk-overlay-container button[color="primary"],
        .cdk-overlay-container button[color="warn"]
      `,
    (text) => keywords.some((keyword) => text.includes(keyword) || text === keyword),
  );
  if (primary) {
    return { ...primary, log: ['Clicked confirmation button (primary button):', ...primary.log] };
  }

  const overlay = findLabelledButton(
    '.cdk-overlay-container button, .mat-mdc-dialog-container button',
    (text) => keywords.some((keyword) => text === keyword),
  );
  if (overlay) {
    return { ...overlay, log: ['Clicked confirmation button (overlay button):', ...overlay.log] };
  }

  for (const button of document.querySelectorAll<HTMLElement>(
    '[role="dialog"] button, [role="alertdialog"] button',
  )) {
    if (button.closest(VOYAGER_DIALOG_ANCESTOR_SELECTOR) || !isVisibleElement(button)) continue;
    const visibleText = extractMenuItemVisibleText(button).toLowerCase();
    const rawText = button.textContent?.toLowerCase().trim() || '';
    if (
      (visibleText && matchesDeleteKeyword(visibleText, keywords)) ||
      (rawText && matchesDeleteKeyword(rawText, keywords))
    ) {
      return {
        button,
        log: ['Clicked confirmation button (dialog button):', visibleText || rawText],
      };
    }
  }

  const last = findLastDialogAction();
  return last ? { button: last, log: ['Clicked last button in dialog actions'] } : null;
}

/** Confirms Gemini's delete dialog if one appears; no dialog is fine. */
export async function confirmDeleteIfNeeded(
  isCurrent: () => boolean,
  signal: AbortSignal,
): Promise<void> {
  const keywords = getDeleteKeywords();
  const outcome = await clickWhenFound(() => findDeleteConfirmButton(keywords), isCurrent, signal);
  if (outcome === 'timeout') {
    menuDebug(
      'log',
      'No confirmation dialog detected after',
      NATIVE_ACTION_TIMING.MAX_BUTTON_WAIT_TIME,
      'ms',
    );
  }
}

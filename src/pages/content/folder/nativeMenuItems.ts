import { getTranslationSyncUnsafe } from '@/utils/i18n';

import { isSelfContainedRoleMenu } from '../export/menuTargets';
import {
  type FindResult,
  type FoundButton,
  clickWhenFound,
  extractMenuItemIconNames,
  extractMenuItemVisibleText,
  getDeleteKeywords,
  isDeleteIconName,
  matchesDeleteKeyword,
} from './nativeMenuShared';
import { isReactMenuTrigger, markOwnedMenuRenaming, ownedBaseUiMenu } from './nativeMenuTrigger';
import { isVisibleElement, isVoyagerOwned, snapshotDialogs } from './nativeOwnership';

/**
 * Finds Rename or Delete in the menu a row's trigger opened. A Base UI popup
 * the trigger owns is searched alone, by test id, then icon, then label. The
 * Angular overlay keeps its original document-wide lookups.
 */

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

/** How the Delete item was reached, which decides how its confirmation is found. */
export interface NativeDeleteClick {
  /** `owned`: a Base UI popup bound to the row's trigger; `legacy`: the Angular overlay. */
  via: 'owned' | 'legacy';
  /** Dialogs mounted just before the click; the confirmation must be a new one. */
  dialogsBefore: Set<HTMLElement>;
}

interface OwnedItemSpec {
  testId: string;
  icons: (name: string) => boolean;
  labels: () => string[];
  name: string;
}

function getRenameKeywords(): string[] {
  const translated = getTranslationSyncUnsafe('folder_rename')?.trim().toLowerCase();
  const labels = new Set<string>(RENAME_FALLBACK_LABELS);
  if (translated && translated !== 'folder_rename') labels.add(translated);
  return Array.from(labels);
}

/** One look inside the owned popup: test id, then icon glyph, then an exact label. */
function findInOwnedMenu(panel: HTMLElement, spec: OwnedItemSpec): FoundButton | null {
  const items = Array.from(panel.querySelectorAll<HTMLElement>('[role="menuitem"], button')).filter(
    (item) => !isVoyagerOwned(item, panel) && isVisibleElement(item),
  );
  const hasTestId = (el: Element) => el.getAttribute('data-test-id') === spec.testId;
  const byTestId = items.find(
    (item) =>
      hasTestId(item) || Array.from(item.querySelectorAll('[data-test-id]')).some(hasTestId),
  );
  if (byTestId) return { button: byTestId, log: [`Clicked ${spec.name} (owned menu, test-id)`] };
  const byIcon = items.find((item) => extractMenuItemIconNames(item).some(spec.icons));
  if (byIcon) return { button: byIcon, log: [`Clicked ${spec.name} (owned menu, icon)`] };
  const labels = spec.labels();
  const byLabel = items.filter((item) =>
    labels.includes(extractMenuItemVisibleText(item).toLowerCase()),
  );
  return byLabel.length === 1
    ? { button: byLabel[0], log: [`Clicked ${spec.name} (owned menu, label)`] }
    : null;
}

/** Never let an Angular lookup reach into a Base UI popup: only ownership may pick those. */
function outsideBaseUiMenu(el: HTMLElement): boolean {
  const menu = el.closest<HTMLElement>('[role="menu"]');
  return !menu || !isSelfContainedRoleMenu(menu);
}

/**
 * Prefer the popup `trigger` owns. Without one, a React row waits (never a
 * document-wide lookup); any other row uses the Angular overlay lookups.
 */
function findForTrigger(
  trigger: HTMLElement | undefined,
  spec: OwnedItemSpec,
  legacy: () => FoundButton | null,
): { found: FindResult; via: NativeDeleteClick['via'] } {
  if (trigger) {
    const owned = ownedBaseUiMenu(trigger);
    if (owned === 'lost') return { found: 'lost', via: 'owned' };
    if (owned) return { found: findInOwnedMenu(owned, spec), via: 'owned' };
    if (isReactMenuTrigger(trigger)) return { found: null, via: 'owned' };
  }
  return { found: legacy(), via: 'legacy' };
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

function findLegacyRenameButton(): FoundButton | null {
  const byTestId = document.querySelector('[data-test-id="rename-button"]') as HTMLElement | null;
  if (byTestId && isVisibleElement(byTestId) && outsideBaseUiMenu(byTestId)) {
    return { button: byTestId, log: ['Clicked rename button (by test-id)'] };
  }
  const byIcon = findOverlayItemByIcon((icon) => {
    const text = icon.textContent?.toLowerCase().trim() || '';
    return text === 'edit' || text === 'edit_square';
  });
  return byIcon ? { button: byIcon, log: ['Clicked rename button (by icon)'] } : null;
}

const RENAME_SPEC: OwnedItemSpec = {
  testId: 'rename-button',
  icons: (name) => RENAME_ICON_NAMES.includes(name),
  labels: getRenameKeywords,
  name: 'rename button',
};

/** Waits for Rename in the menu `trigger` opened and clicks it. */
export async function waitForRenameButtonAndClick(trigger?: HTMLElement): Promise<boolean> {
  const outcome = await clickWhenFound(
    () => {
      if (trigger) markOwnedMenuRenaming(trigger);
      return findForTrigger(trigger, RENAME_SPEC, findLegacyRenameButton).found;
    },
    () => true,
  );
  return outcome === 'clicked';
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
  ).filter(outsideBaseUiMenu);
  seen.testIdCount = candidates.length;
  const visible = candidates.filter((el) => isVisibleElement(el));
  seen.visibleTestIdCount = visible.length;
  // Prefer one that lives inside an open menu / overlay panel.
  const button =
    visible.find((el) => el.closest('.mat-mdc-menu-panel, .cdk-overlay-pane')) ?? visible[0];
  return button ? { button, log: ['Clicked delete button (by test-id)'] } : null;
}

function findDeleteByText(keywords: string[], seen: DeleteSearch): FoundButton | null {
  const menuItems = Array.from(
    document.querySelectorAll<HTMLElement>(
      '.cdk-overlay-container button[role="menuitem"], ' +
        '.cdk-overlay-container [role="menuitem"], ' +
        '.mat-mdc-menu-content button, ' +
        '.mat-menu-content button',
    ),
  );
  seen.menuItemTexts = menuItems.map((el) => el.textContent?.trim().slice(0, 20) || '');
  for (const item of menuItems) {
    if (!isVisibleElement(item)) continue;
    const text = item.textContent?.toLowerCase().trim() || '';
    if (text && matchesDeleteKeyword(text, keywords)) {
      return { button: item, log: ['Clicked delete button (by text):', text] };
    }
  }
  return null;
}

/** One look in the Angular overlay for Delete: by test id, by label, then by icon. */
function findLegacyDeleteMenuItem(keywords: string[], seen: DeleteSearch): FoundButton | null {
  const found = findDeleteByTestId(seen) ?? findDeleteByText(keywords, seen);
  if (found) return found;
  const byIcon = findOverlayItemByIcon(
    (icon) =>
      isDeleteIconName(icon.textContent?.toLowerCase().trim()) ||
      isDeleteIconName(icon.getAttribute('fonticon')),
  );
  return byIcon ? { button: byIcon, log: ['Clicked delete button (by icon)'] } : null;
}

/** Waits for Delete in the menu `trigger` opened and clicks it; null when it never did. */
export async function waitForDeleteButtonAndClick(
  isCurrent: () => boolean,
  signal: AbortSignal,
  trigger?: HTMLElement,
): Promise<NativeDeleteClick | null> {
  const keywords = getDeleteKeywords();
  const seen: DeleteSearch = {
    testIdCount: 0,
    visibleTestIdCount: 0,
    overlayPanes: 0,
    menuPanels: 0,
    menuItemTexts: [],
  };
  const spec: OwnedItemSpec = {
    testId: 'delete-button',
    icons: isDeleteIconName,
    labels: () => keywords,
    name: 'delete button',
  };
  const recordOverlays = () => {
    seen.overlayPanes = document.querySelectorAll('.cdk-overlay-pane').length;
    seen.menuPanels = document.querySelectorAll('.mat-mdc-menu-panel').length;
  };
  let click: NativeDeleteClick | null = null;
  const outcome = await clickWhenFound(
    () => {
      const { found, via } = findForTrigger(trigger, spec, () =>
        findLegacyDeleteMenuItem(keywords, seen),
      );
      // Snapshot right before the click, so only a dialog it opens can confirm it.
      if (found && found !== 'lost') click = { via, dialogsBefore: snapshotDialogs() };
      return found;
    },
    isCurrent,
    signal,
    recordOverlays,
  );
  if (outcome === 'clicked') return click;
  if (outcome !== 'timeout') return null;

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
  return null;
}

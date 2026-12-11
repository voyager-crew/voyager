import { menuDebug } from './nativeMenuShared';
import { closeOwnedMenu, isReactMenuTrigger, ownedBaseUiMenu } from './nativeMenuTrigger';

/**
 * Drives Gemini's own conversation menu and delete dialog the way a user does:
 * open the ⋮ menu, find Rename or Delete, confirm. Stateless; a caller passes
 * `isCurrent` so a long wait stops once its action no longer applies.
 *
 * - nativeMenuTrigger: open a row's ⋮ and bind the popup it owns
 * - nativeMenuItems: find Rename / Delete in that popup
 * - nativeDeleteConfirm: confirm the dialog that Delete opened
 */

export {
  NATIVE_ACTION_TIMING,
  delay,
  extractMenuItemIconNames,
  extractMenuItemVisibleText,
  getDeleteKeywords,
  isDeleteIconName,
  matchesDeleteKeyword,
  menuDebug,
} from './nativeMenuShared';
export {
  clickMoreButton,
  closeOwnedMenu,
  controlledIds,
  waitForOwnedMenuClose,
} from './nativeMenuTrigger';
export {
  type NativeDeleteClick,
  waitForDeleteButtonAndClick,
  waitForRenameButtonAndClick,
} from './nativeMenuItems';
export { confirmDeleteIfNeeded } from './nativeDeleteConfirm';

/** Angular: the CDK backdrop closes the open mat-menu (the original behaviour). */
export function clickBackdropToCloseMenu(): void {
  const backdrop = document.querySelector('.cdk-overlay-backdrop') as HTMLElement | null;
  if (backdrop) {
    backdrop.click();
    menuDebug('log', 'Clicked backdrop to close menu');
  }
}

/**
 * Closes the menu `trigger` opened and nothing else: its owned Base UI popup,
 * or (Angular rows only) the CDK backdrop. A React row whose popup is not
 * bound is left alone rather than closing someone else's menu.
 */
export function closeRowMenu(trigger: HTMLElement | null | undefined): void {
  if (trigger && closeOwnedMenu(trigger)) return;
  if (trigger && (isReactMenuTrigger(trigger) || ownedBaseUiMenu(trigger))) return;
  clickBackdropToCloseMenu();
}

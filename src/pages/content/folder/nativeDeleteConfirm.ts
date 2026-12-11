import type { NativeDeleteClick } from './nativeMenuItems';
import {
  type FindResult,
  type FoundButton,
  NATIVE_ACTION_TIMING,
  clickWhenFound,
  extractMenuItemVisibleText,
  getDeleteKeywords,
  menuDebug,
} from './nativeMenuShared';
import {
  isShownDialog,
  isVisibleElement,
  isVoyagerOwned,
  newNativeDialog,
} from './nativeOwnership';

/** A test id naming the confirm action as a whole word (`confirm-button`, `confirm_delete`). */
const CONFIRM_TEST_ID = /(^|[-_])confirm([-_]|$)/;

/**
 * Confirms Gemini's delete dialog. After a Delete from a Base UI popup the
 * confirmation is bound to the one native dialog that appeared after that
 * click, and only its own confirm action is pressed. The Angular dialog keeps
 * its original lookups.
 */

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

/** A two-button Angular dialog puts the destructive action last. */
function findLastDialogAction(): HTMLElement | null {
  const dialogActions = document.querySelector(
    '.mat-mdc-dialog-actions, .cdk-overlay-container .mat-dialog-actions',
  );
  const buttons = dialogActions?.querySelectorAll<HTMLElement>('button');
  if (!buttons || buttons.length < 2) return null;
  const last = buttons[buttons.length - 1];
  return isVisibleElement(last) ? last : null;
}

/** One look for the Angular delete dialog's confirm button. */
function findLegacyConfirmButton(keywords: string[]): FoundButton | null {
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

  const last = findLastDialogAction();
  return last ? { button: last, log: ['Clicked last button in dialog actions'] } : null;
}

/**
 * The confirm action of `dialog`: the one button whose test id names confirm,
 * else the one button whose whole label is a delete keyword ("Do not delete"
 * never matches "delete"). Anything less proven clicks nothing.
 */
export function findDialogConfirmAction(
  dialog: HTMLElement,
  keywords: string[],
): FoundButton | null {
  const buttons = Array.from(dialog.querySelectorAll<HTMLElement>('button')).filter(
    (button) =>
      !isVoyagerOwned(button, dialog) &&
      isVisibleElement(button) &&
      // A disabled confirm swallows the click, so it must not count as a delete.
      !button.matches(':disabled, [aria-disabled="true"]'),
  );
  const byTestId = buttons.filter((button) => {
    const testId = button.getAttribute('data-test-id')?.toLowerCase() ?? '';
    return CONFIRM_TEST_ID.test(testId) && !/cancel|\bnot?\b/.test(testId);
  });
  if (byTestId.length === 1) {
    return { button: byTestId[0], log: ['Clicked confirmation button (dialog test-id)'] };
  }
  const byLabel = buttons.filter((button) =>
    keywords.includes(extractMenuItemVisibleText(button).toLowerCase()),
  );
  return byLabel.length === 1
    ? { button: byLabel[0], log: ['Clicked confirmation button (dialog label)'] }
    : null;
}

/** Binds to the first native dialog that appeared after the Delete click, then confirms it. */
function ownedDialogFinder(before: ReadonlySet<HTMLElement>, keywords: string[]) {
  let bound: HTMLElement | null = null;
  return (): FindResult => {
    if (bound && (!bound.isConnected || !isShownDialog(bound))) return 'lost';
    bound ??= newNativeDialog(before);
    return bound ? findDialogConfirmAction(bound, keywords) : null;
  };
}

/**
 * Confirms Gemini's delete dialog. Angular: no dialog is fine (as before).
 * React: true only when the bound dialog's confirm was actually clicked.
 */
export async function confirmDeleteIfNeeded(
  isCurrent: () => boolean,
  signal: AbortSignal,
  click?: NativeDeleteClick | null,
): Promise<boolean> {
  const keywords = getDeleteKeywords();
  const find =
    click?.via === 'owned'
      ? ownedDialogFinder(click.dialogsBefore, keywords)
      : () => findLegacyConfirmButton(keywords);
  const outcome = await clickWhenFound(find, isCurrent, signal);
  if (outcome === 'timeout' || outcome === 'lost') {
    menuDebug(
      'log',
      'No confirmation dialog detected after',
      NATIVE_ACTION_TIMING.MAX_BUTTON_WAIT_TIME,
      'ms',
    );
  }
  return click?.via === 'owned' ? outcome === 'clicked' : true;
}

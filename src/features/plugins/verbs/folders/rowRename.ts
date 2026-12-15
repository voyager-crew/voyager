import { isRendered } from '@/core/utils/renderedElements';
import { extractMenuItemVisibleText, getRenameKeywords } from '@/features/folder/nativeMenuLabels';
import type { FoldersRowMenu } from '@/features/plugins/sites/sections/foldersData';

import { SUBMENU_ITEM, closeMenu, itemsOf, menuOf, nextFrame } from './rowMenuDom';
import type { SectionDom } from './sectionDom';
import type { NativeRenameOptions } from './types';

/** Frames to wait for the menu, as "Move to folder" does. */
const MENU_WAIT_FRAMES = 10;
/** Frames the row stays revealed while the site's name field takes focus. */
const FIELD_WAIT_FRAMES = 30;

export interface RowRenameSite {
  readonly dom: Pick<SectionDom, 'rowElement' | 'list' | 'title'>;
  /** Marks Voyager's own "Move to folder" entry, which is never the site's rename. */
  readonly entryAttribute: string;
}

async function waitFor<T>(
  read: () => T | null,
  frames: number,
  active: () => boolean,
): Promise<T | null> {
  for (let frame = 0; frame <= frames && active(); frame += 1) {
    const value = read();
    if (value) return value;
    await nextFrame();
  }
  return null;
}

/** The editor may be inline or in a newly opened dialog prefilled with this row's title. */
function focusedNameField(
  row: HTMLElement | null,
  doc: Document,
  title: string,
  previous: Set<Element>,
): HTMLElement | null {
  const field = doc.activeElement;
  if (!(field instanceof HTMLElement)) return null;
  const editable =
    field instanceof HTMLInputElement ||
    field instanceof HTMLTextAreaElement ||
    field.isContentEditable;
  if (!editable) return null;
  if (row?.contains(field)) return field;
  const dialog = field.closest('dialog, [role="dialog"]');
  return dialog &&
    !previous.has(dialog) &&
    title &&
    field instanceof HTMLInputElement &&
    field.value.trim() === title
    ? field
    : null;
}

/**
 * Return only the editor opened for this row. The sidebar sync confirms
 * whether the user saved a new title before clearing a local override.
 */
export function createRowRename(
  spec: FoldersRowMenu,
  site: RowRenameSite,
  doc: Document = document,
): (id: string, options: NativeRenameOptions) => Promise<HTMLElement | null> {
  // Format 1's plainItem is a historical position. Pin can now precede Rename.
  const renameItemOf = (menu: HTMLElement): HTMLElement | null => {
    const labels = getRenameKeywords();
    const matches = itemsOf(menu, spec.item).filter(
      (item) =>
        !item.matches(
          `${SUBMENU_ITEM}, :disabled, [aria-disabled="true"], [data-disabled], [inert] *`,
        ) &&
        !item.hasAttribute(site.entryAttribute) &&
        isRendered(item) &&
        labels.includes(
          extractMenuItemVisibleText(item)
            .replace(/(?:…|\.\.\.)$/, '')
            .trimEnd()
            .toLowerCase(),
        ),
    );
    return matches.length === 1 ? matches[0] : null;
  };

  return async (id, options) => {
    const row = site.dom.rowElement(id, doc);
    const conversation = row ? site.dom.list(row).find((found) => found.id === id) : undefined;
    const trigger = row?.querySelector<HTMLElement>(spec.trigger);
    if (
      !conversation ||
      !trigger ||
      !options.active() ||
      trigger.matches(':disabled, [aria-disabled="true"], [inert] *')
    )
      return null;
    const shownTitle = site.dom.title(conversation);
    const release = options.reveal(id);
    try {
      trigger.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          isPrimary: true,
          pointerType: 'mouse',
        }),
      );
      const menu = await waitFor(
        () => menuOf(spec, trigger, doc),
        MENU_WAIT_FRAMES,
        options.active,
      );
      if (!menu) return null;
      const rename = renameItemOf(menu);
      if (
        !rename ||
        !options.active() ||
        site.dom.rowElement(id, doc) !== row ||
        menuOf(spec, trigger, doc) !== menu
      ) {
        closeMenu(menu);
        return null;
      }
      const dialogs = new Set(doc.querySelectorAll('dialog, [role="dialog"]'));
      rename.click();
      // Keep the row shown until the field has focus. The site may render the row
      // again, so look it up by id each frame.
      return await waitFor(
        () => focusedNameField(site.dom.rowElement(id, doc), doc, shownTitle, dialogs),
        FIELD_WAIT_FRAMES,
        options.active,
      );
    } finally {
      // The hiding rule spares a row that holds focus, so the field stays shown.
      release();
    }
  };
}

/** The floating panel's folder menu raises its callbacks and leaves the data to the host. */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  FLOATING_PANEL_CLASS,
  click,
  contextMenu,
  destroyMountedPanels,
  folderHeader,
  mountPanel,
  panelRoot,
  requireElement,
} from './floatingPanelHarness';

vi.mock('@/utils/i18n', () => ({
  getTranslationSyncUnsafe: (key: string) => key,
}));

afterEach(() => {
  destroyMountedPanels();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('floating panel folder menu', () => {
  it('fires context-menu pin and delete callbacks without mutating data directly', () => {
    const onToggleFolderPinned = vi.fn();
    const onDeleteFolder = vi.fn();
    const confirmFolderRemoval = vi.fn<(anchor: HTMLElement, onConfirm: () => void) => void>();
    const handle = mountPanel({ onToggleFolderPinned, onDeleteFolder, confirmFolderRemoval });

    contextMenu(folderHeader(panelRoot(handle), 'folder-a'));
    const pinButton = Array.from(
      panelRoot(handle).querySelectorAll<HTMLButtonElement>(`.${FLOATING_PANEL_CLASS}__menu-item`),
    ).find((button) => button.textContent === 'floatingPanelPinFolder');
    click(pinButton!);
    expect(onToggleFolderPinned).toHaveBeenCalledWith('folder-a');

    contextMenu(folderHeader(panelRoot(handle), 'folder-a'));
    const deleteButton = requireElement<HTMLButtonElement>(
      panelRoot(handle),
      `.${FLOATING_PANEL_CLASS}__menu-item--danger`,
    );
    click(deleteButton);

    // The host asks beside the folder's row; nothing is deleted until it answers.
    const [anchor, onConfirm] = confirmFolderRemoval.mock.calls[0];
    expect(anchor).toBe(folderHeader(panelRoot(handle), 'folder-a'));
    expect(onDeleteFolder).not.toHaveBeenCalled();
    onConfirm();

    expect(onDeleteFolder).toHaveBeenCalledWith('folder-a');
    expect(panelRoot(handle).textContent).toContain('Alpha');
  });

  it('fires onSetFolderColor from the context-menu color swatches', () => {
    const onSetFolderColor = vi.fn();
    const handle = mountPanel({ onSetFolderColor });

    contextMenu(folderHeader(panelRoot(handle), 'folder-a'));
    const redSwatch = requireElement<HTMLButtonElement>(
      panelRoot(handle),
      `.${FLOATING_PANEL_CLASS}__color-swatch[aria-label="folder_color_red"]`,
    );
    click(redSwatch);

    expect(onSetFolderColor).toHaveBeenCalledWith('folder-a', 'red');
  });
});

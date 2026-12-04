export const DELETE_CONFIRM_CLASS = 'gv-highlight-delete-confirm';

interface DeleteGuardOptions {
  /** Explains what the delete takes with it, shown left of the choice. */
  message: string;
  keepLabel: string;
  deleteLabel: string;
  /** Whether this delete needs the choice: the highlight carries a note. */
  needsConfirm: () => boolean;
  onConfirm: () => void;
}

/**
 * Makes `deleteButton` ask before deleting while `needsConfirm()` holds: its click swaps the
 * `actions` row for a row that says what goes with it and offers Keep and Delete. Keep restores
 * the row; Delete restores it and confirms. Returns the teardown.
 */
export function guardDeleteButton(
  actions: HTMLElement,
  deleteButton: HTMLButtonElement,
  options: DeleteGuardOptions,
): () => void {
  const row = document.createElement('div');
  row.className = `gv-highlight-popover-actions ${DELETE_CONFIRM_CLASS}`;
  row.hidden = true;
  const message = document.createElement('span');
  message.className = 'gv-highlight-delete-confirm-message';
  message.textContent = options.message;
  const keep = document.createElement('button');
  keep.type = 'button';
  keep.className = 'gv-highlight-popover-button';
  keep.textContent = options.keepLabel;
  const confirm = document.createElement('button');
  confirm.type = 'button';
  confirm.className = 'gv-highlight-popover-button gv-highlight-popover-button-destructive';
  confirm.textContent = options.deleteLabel;
  row.append(message, keep, confirm);
  actions.after(row);

  const showChoice = (asking: boolean): void => {
    row.hidden = !asking;
    actions.hidden = asking;
  };
  const onDelete = (): void => {
    if (!options.needsConfirm()) {
      options.onConfirm();
      return;
    }
    showChoice(true);
    keep.focus({ preventScroll: true });
  };
  const onKeep = (): void => {
    showChoice(false);
    deleteButton.focus({ preventScroll: true });
  };
  const onConfirm = (): void => {
    showChoice(false);
    options.onConfirm();
  };
  deleteButton.addEventListener('click', onDelete);
  keep.addEventListener('click', onKeep);
  confirm.addEventListener('click', onConfirm);
  return () => {
    deleteButton.removeEventListener('click', onDelete);
    keep.removeEventListener('click', onKeep);
    confirm.removeEventListener('click', onConfirm);
    row.remove();
    actions.hidden = false;
  };
}

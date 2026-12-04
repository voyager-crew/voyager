const DISARM_MS = 3_000;

export const ARMED_DELETE_CLASS = 'gv-highlight-popover-button-armed';

interface DeleteGuardOptions {
  label: string;
  armedLabel: string;
  /** Whether this click should ask for a second one: the highlight carries a note. */
  needsConfirm: () => boolean;
  onConfirm: () => void;
}

/**
 * Turns `button` into a two-click delete while `needsConfirm()` holds: the first click relabels it
 * for a few seconds, a second click in that window deletes. Returns the teardown.
 */
export function guardDeleteButton(
  button: HTMLButtonElement,
  options: DeleteGuardOptions,
): () => void {
  let disarmTimer: number | null = null;
  const disarm = (): void => {
    if (disarmTimer !== null) window.clearTimeout(disarmTimer);
    disarmTimer = null;
    button.classList.remove(ARMED_DELETE_CLASS);
    button.textContent = options.label;
  };
  const onClick = (): void => {
    if (disarmTimer === null && options.needsConfirm()) {
      button.classList.add(ARMED_DELETE_CLASS);
      button.textContent = options.armedLabel;
      disarmTimer = window.setTimeout(disarm, DISARM_MS);
      return;
    }
    disarm();
    options.onConfirm();
  };
  button.addEventListener('click', onClick);
  return () => {
    disarm();
    button.removeEventListener('click', onClick);
  };
}

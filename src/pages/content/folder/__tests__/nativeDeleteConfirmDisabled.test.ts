import { afterEach, describe, expect, it, vi } from 'vitest';

import { findDialogConfirmAction } from '../nativeDeleteConfirm';

vi.mock('@/utils/i18n', () => ({ getTranslationSyncUnsafe: (key: string) => key }));

function dialogWith(confirm: HTMLButtonElement): HTMLElement {
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  const cancel = document.createElement('button');
  cancel.textContent = 'Cancel';
  confirm.textContent = 'Delete';
  for (const button of [cancel, confirm]) {
    Object.defineProperty(button, 'offsetParent', { get: () => document.body });
    dialog.appendChild(button);
  }
  document.body.appendChild(dialog);
  return dialog;
}

describe('findDialogConfirmAction', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('finds an enabled Delete', () => {
    const confirm = document.createElement('button');
    expect(findDialogConfirmAction(dialogWith(confirm), ['delete'])?.button).toBe(confirm);
  });

  it.each([
    ['disabled', (button: HTMLButtonElement) => (button.disabled = true)],
    ['aria-disabled', (button: HTMLButtonElement) => button.setAttribute('aria-disabled', 'true')],
  ])('never counts a %s Delete as confirmed', (_name, disable) => {
    const confirm = document.createElement('button');
    disable(confirm);
    expect(findDialogConfirmAction(dialogWith(confirm), ['delete'])).toBeNull();
  });
});

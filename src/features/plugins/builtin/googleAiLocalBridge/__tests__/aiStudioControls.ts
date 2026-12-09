/**
 * AI Studio's Material controls as surveyed on 2026-12-09
 * (/tmp/aistudio-bridge/html), trimmed to the attributes the bridge reads:
 * `mat-select` overlays, slide-toggle switches, radio toggles and the
 * system instructions dialog.
 */
export function matSelect(label: string, value: string): string {
  return `<mat-select role="combobox" aria-haspopup="listbox" aria-label="${label}" aria-disabled="false"><div class="mat-mdc-select-trigger"><div class="mat-mdc-select-value"><span class="mat-mdc-select-value-text"><span class="mat-mdc-select-min-line">${value}</span></span></div></div></mat-select>`;
}

export function slideToggle(label: string, on: boolean, disabled = false): string {
  return `<ms-run-settings-slide-toggle text="${label}"><div class="wrapper"><p class="label">${label}</p><mat-slide-toggle><button role="switch" type="button" aria-label="${label}" aria-checked="${on}"${disabled ? ' disabled' : ''}></button></mat-slide-toggle></div></ms-run-settings-slide-toggle>`;
}

export function radioToggle(
  attrs: string,
  options: readonly (readonly [string, string])[],
  checked: string,
): string {
  const radios = options
    .map(
      ([value, label]) =>
        `<button ms-button role="radio" class="toggle-button" aria-checked="${value === checked}" data-value="${value}" aria-disabled="false"><span class="material-symbols-outlined" aria-hidden="true">icon</span><span class="toggle-label">${label}</span></button>`,
    )
    .join('');
  return `<ms-button-toggle ${attrs}><div role="radiogroup" class="toggle-group">${radios}</div></ms-button-toggle>`;
}

export function settingsItem(title: string, body: string, attrs = ''): string {
  return `<div class="settings-item settings-item-column" ${attrs}><div class="item-about"><div class="item-description"><h3 class="item-description-title">${title}</h3></div></div><div class="item-input">${body}</div></div>`;
}

/** Click a `mat-select`: its options in the CDK overlay; picking one updates the value and closes. */
let selectOptions: Readonly<Record<string, readonly string[]>> = {};
let selectsWired = false;

export function wireMatSelects(options: Readonly<Record<string, readonly string[]>>): void {
  selectOptions = options;
  if (selectsWired) return;
  selectsWired = true;
  document.addEventListener('click', (event) => {
    const select = (event.target as Element).closest?.('mat-select');
    if (!select) return;
    const label = select.getAttribute('aria-label') ?? '';
    const container = document.createElement('div');
    container.className = 'cdk-overlay-container';
    container.innerHTML = `<div class="cdk-overlay-backdrop"></div><div role="listbox">${(
      selectOptions[label] ?? []
    )
      .map(
        (text) =>
          `<mat-option role="option"><span class="mdc-list-item__primary-text">${text}</span></mat-option>`,
      )
      .join('')}</div>`;
    for (const option of container.querySelectorAll('mat-option')) {
      option.addEventListener('click', () => {
        select.querySelector('.mat-mdc-select-min-line')!.textContent = option.textContent;
        container.remove();
      });
    }
    container
      .querySelector('.cdk-overlay-backdrop')!
      .addEventListener('click', () => container.remove());
    document.body.appendChild(container);
  });
}

/** Switches flip on click; Function calling is disabled while Search grounding is on. */
export function wireSwitches(): void {
  const sync = () => {
    const search = document.querySelector(
      '[role="switch"][aria-label="Grounding with Google Search"]',
    );
    const fn = document.querySelector<HTMLButtonElement>(
      '[role="switch"][aria-label="Function calling"]',
    );
    if (fn) fn.disabled = search?.getAttribute('aria-checked') === 'true';
  };
  for (const toggle of document.querySelectorAll<HTMLButtonElement>(
    'ms-run-settings [role="switch"]',
  )) {
    toggle.addEventListener('click', () => {
      if (toggle.disabled) return;
      toggle.setAttribute('aria-checked', String(toggle.getAttribute('aria-checked') !== 'true'));
      sync();
    });
  }
  sync();
}

export function wireRadios(): void {
  for (const radio of document.querySelectorAll<HTMLElement>('button[role="radio"]')) {
    radio.addEventListener('click', () => {
      for (const sibling of radio.parentElement!.querySelectorAll('button[role="radio"]')) {
        sibling.setAttribute('aria-checked', String(sibling === radio));
      }
    });
  }
}

/** The card opens a dialog with the instructions textarea and a close button. */
export function wireSystemInstructions(store: { text: string }): void {
  const card = document.querySelector<HTMLElement>('[data-test-system-instructions-card]');
  card?.addEventListener('click', () => {
    const dialog = document.createElement('mat-dialog-container');
    dialog.innerHTML = `<div class="panel-header"><span class="title">System instructions</span><button aria-label="Close panel" data-test-close-button></button></div><textarea aria-label="System instructions" placeholder="Optional tone and style instructions for the model"></textarea>`;
    const area = dialog.querySelector('textarea')!;
    area.value = store.text;
    area.addEventListener('input', () => {
      store.text = area.value;
    });
    dialog
      .querySelector('[data-test-close-button]')!
      .addEventListener('click', () => dialog.remove());
    document.body.appendChild(dialog);
  });
}

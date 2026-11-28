/** Gemini's Deep Research Share & Export menu as the page renders it, for the menu tests. */

export function createNativeMenuButton({
  testId,
  label,
  iconName,
  buttonClassName,
  iconClassName,
}: {
  testId: string;
  label: string;
  iconName: string;
  buttonClassName: string;
  iconClassName: string;
}): HTMLButtonElement {
  const button = document.createElement('button');
  button.className = buttonClassName;
  button.setAttribute('role', 'menuitem');
  button.setAttribute('tabindex', '0');
  button.setAttribute('data-test-id', testId);

  const icon = document.createElement('mat-icon');
  icon.className = iconClassName;
  icon.setAttribute('fonticon', iconName);
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '';

  const text = document.createElement('span');
  text.className = 'mat-mdc-menu-item-text';
  text.textContent = label;

  const ripple = document.createElement('div');
  ripple.className = 'mat-ripple mat-mdc-menu-ripple';
  ripple.setAttribute('matripple', '');

  button.appendChild(icon);
  button.appendChild(text);
  button.appendChild(ripple);
  return button;
}

export function createDeepResearchReportMenuPanel(
  shareMarker = 'share-button-tooltip-container',
): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'mat-mdc-menu-panel';
  panel.setAttribute('role', 'menu');

  const content = document.createElement('div');
  content.className = 'mat-mdc-menu-content';

  const shareContainer = document.createElement('div');
  shareContainer.setAttribute('data-test-id', shareMarker);
  const shareButtonWrapper = document.createElement('share-button');
  const shareButton = createNativeMenuButton({
    testId: 'share-button',
    label: 'Share',
    iconName: 'share',
    buttonClassName:
      'mat-mdc-menu-item mat-focus-indicator share-button menu-item-button ng-star-inserted',
    iconClassName:
      'mat-icon notranslate gds-icon-l google-symbols mat-ligature-font mat-icon-no-color',
  });
  shareButtonWrapper.appendChild(shareButton);
  shareContainer.appendChild(shareButtonWrapper);
  content.appendChild(shareContainer);

  const exportToDocs = document.createElement('export-to-docs-button');
  exportToDocs.setAttribute('data-test-id', 'export-to-docs-button');
  const docsButton = createNativeMenuButton({
    testId: 'export-to-docs-button',
    label: 'Export to Docs',
    iconName: 'docs',
    buttonClassName: 'mat-mdc-menu-item mat-focus-indicator menu-item-button ng-star-inserted',
    iconClassName:
      'mat-icon notranslate google-symbols mat-ligature-font mat-icon-no-color ng-star-inserted',
  });
  exportToDocs.appendChild(docsButton);
  content.appendChild(exportToDocs);

  const copyButton = document.createElement('copy-button');
  copyButton.setAttribute('data-test-id', 'copy-button');
  const nativeCopyButton = createNativeMenuButton({
    testId: 'copy-button',
    label: 'Copy contents',
    iconName: 'content_copy',
    buttonClassName:
      'mat-mdc-menu-item mat-focus-indicator copy-button menu-item-button ng-star-inserted',
    iconClassName: 'mat-icon notranslate google-symbols mat-ligature-font mat-icon-no-color',
  });
  copyButton.appendChild(nativeCopyButton);
  content.appendChild(copyButton);

  panel.appendChild(content);
  document.body.appendChild(panel);
  return panel;
}

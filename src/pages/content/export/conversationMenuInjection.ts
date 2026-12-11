import {
  isDeepResearchReportMenuPanel,
  isDeepResearchReportOpen,
} from '@/core/gemini/deepResearch/reportSurface';
import packaged from '@/features/plugins/catalog/sites/gemini/selector-data/menu-packaged.json';

import {
  createMenuItemFromNativeTemplate,
  updateMenuItemTemplateLabel,
} from '../shared/nativeMenuItemTemplate';
import {
  associatedMenuTrigger,
  onlineMenuActionIsCurrent,
  isOnlineMenuActionCurrent,
  retireOnlineMenuAction,
  retireOnlineMenuActions,
} from './menuLifetime';
import {
  findMenuContent,
  usesOnlineMenuPanel,
  isMenuPanel,
  isSelfContainedRoleMenu,
} from './menuTargets';

export { MENU_PANEL_SELECTOR, findMenuContent } from './menuTargets';

export type ConversationMenuExportOptions = {
  label: string;
  tooltip: string;
  onClick: () => void;
};

export type ConversationMenuType = 'top' | 'sidebar';

export type ConversationMenuContext = {
  menuType: ConversationMenuType;
  trigger: HTMLElement | null;
};

export type ResponseMenuContext = {
  trigger: HTMLElement | null;
};

const MENU_BUTTON_CLASS = 'gv-export-conversation-menu-btn';
const RESPONSE_MENU_BUTTON_CLASS = 'gv-export-response-menu-btn';
const REPORT_MENU_BUTTON_CLASS = 'gv-export-report-menu-btn';
const EXPORT_MENU_ITEMS = [MENU_BUTTON_CLASS, RESPONSE_MENU_BUTTON_CLASS, REPORT_MENU_BUTTON_CLASS]
  .map((className) => `.${className}`)
  .join(', ');
/** The report's own items, added by Deep Research export (`deepResearch/menuButton.ts`). */
const DEEP_RESEARCH_MENU_ITEMS = '.gv-deep-research-download, .gv-deep-research-save-report';
const MOVE_TO_FOLDER_BUTTON_CLASS = 'gv-move-to-folder-btn';
const SIDEBAR_CONTAINER_SELECTOR = packaged['menu.sidebar'];
const EXPANDED_MENU_TRIGGER_SELECTOR = packaged['menu.expandedTrigger'];
const RESPONSE_MORE_MENU_TRIGGER_TEST_ID = 'more-menu-button';
const CONVERSATION_MENU_TRIGGER_TEST_IDS = new Set([
  'actions-menu-button',
  'conversation-actions-menu-icon-button',
]);
const MENU_ITEM_SELECTOR = packaged['menu.items'];

function parseControlledIds(trigger: HTMLElement): string[] {
  const raw = `${trigger.getAttribute('aria-controls') || ''} ${
    trigger.getAttribute('aria-owns') || ''
  }`;
  return raw
    .split(/\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function resolveExpandedMenuTrigger(menuPanel: HTMLElement): HTMLElement | null {
  if (usesOnlineMenuPanel(menuPanel)) return associatedMenuTrigger(menuPanel);
  const triggers = Array.from(
    document.querySelectorAll<HTMLElement>(EXPANDED_MENU_TRIGGER_SELECTOR),
  );
  if (triggers.length === 0) return null;

  const panelId = menuPanel.id;
  if (panelId) {
    const matched = triggers.find((trigger) => parseControlledIds(trigger).includes(panelId));
    if (matched) return matched;
  }

  return triggers[triggers.length - 1] || null;
}

function isSidebarConversationTrigger(trigger: HTMLElement): boolean {
  return !!trigger.closest(SIDEBAR_CONTAINER_SELECTOR);
}

function hasDeepResearchReportMarkers(menuContent: HTMLElement): boolean {
  return Boolean(
    menuContent.querySelector('[data-test-id="share-button-tooltip-container"]') ||
    menuContent.querySelector('[data-test-id="export-to-docs-button"]') ||
    menuContent.querySelector('[data-test-id="copy-button"]'),
  );
}

function updateButtonLabelAndTooltip(button: HTMLElement, label: string, tooltip: string): void {
  updateMenuItemTemplateLabel(button, label, tooltip);
}

function findMenuButtonByIcon(menuContent: HTMLElement, iconName: string): HTMLElement | null {
  const items = Array.from(menuContent.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR));
  return (
    items.find((item) => {
      const icon = item.querySelector('mat-icon');
      if (!icon) return false;
      const fontIcon = icon.getAttribute('fonticon') || icon.getAttribute('data-mat-icon-name');
      if (fontIcon === iconName) return true;
      return icon.textContent?.trim() === iconName;
    }) ?? null
  );
}

function closeMenuOverlay(menuPanel: HTMLElement): void {
  const backdrops = document.querySelectorAll<HTMLElement>(packaged['menu.backdrop']);
  const backdrop = backdrops.length > 0 ? backdrops[backdrops.length - 1] : null;
  if (backdrop) {
    backdrop.click();
    return;
  }

  // React owns a Base UI panel: removing its node breaks the next render. Close it the way a
  // keyboard user does, with Escape from inside the menu, so it never reaches as a page-wide key.
  if (isSelfContainedRoleMenu(menuPanel)) {
    menuPanel.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    if (menuPanel.isConnected && menuPanel.hasAttribute('data-open')) {
      const PointerCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
      document.body.dispatchEvent(
        new PointerCtor('pointerdown', { bubbles: true, cancelable: true }),
      );
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    }
    return;
  }

  try {
    menuPanel.remove();
  } catch {}
}

function createMenuItemButton({
  label,
  tooltip,
  onClick,
  menuContent,
  menuPanel,
  injectedClassName,
  iconName,
  excludedClassNames = [],
}: ConversationMenuExportOptions & {
  menuContent: HTMLElement;
  menuPanel: HTMLElement;
  injectedClassName: string;
  iconName: string;
  excludedClassNames?: string[];
}): HTMLElement | null {
  const button = createMenuItemFromNativeTemplate({
    menuContent,
    injectedClassName,
    iconName,
    label,
    tooltip,
    excludedClassNames,
  });
  if (!button) return null;

  const isCurrent = onlineMenuActionIsCurrent(menuPanel, button);
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // A recycled or dismissed menu must never export or move another conversation.
    if (!isCurrent()) return;
    onClick();
    if (isCurrent()) closeMenuOverlay(menuPanel);
  });

  return button;
}

export function isConversationMenuPanel(
  menuPanel: HTMLElement,
  knownTrigger?: HTMLElement | null,
): boolean {
  if (!isMenuPanel(menuPanel)) return false;
  if (menuPanel.classList.contains('gds-mode-switch-menu')) return false;
  if (menuPanel.querySelector('.bard-mode-list-button')) return false;

  const menuContent = findMenuContent(menuPanel);
  if (!menuContent) return false;
  if (usesOnlineMenuPanel(menuPanel) && !associatedMenuTrigger(menuPanel)) return false;
  const hasConversationActions = Boolean(
    menuContent.querySelector('[data-test-id="pin-button"]') ||
    menuContent.querySelector('[data-test-id="rename-button"]') ||
    menuContent.querySelector('[data-test-id="delete-button"]'),
  );
  if (hasConversationActions) return true;

  // Current top conversation menus can also contain Export to Docs. Strong
  // conversation-only actions win before the report-menu exclusion so those
  // menus remain identifiable when Gemini combines both action sets.
  if (hasDeepResearchReportMarkers(menuContent)) return false;

  const hasShareButton = Boolean(menuContent.querySelector('[data-test-id="share-button"]'));
  const trigger = resolveConversationMenuTrigger(menuPanel, knownTrigger);
  const triggerTestId = trigger?.getAttribute('data-test-id') || '';
  if (hasShareButton) {
    return CONVERSATION_MENU_TRIGGER_TEST_IDS.has(triggerTestId);
  }

  // Base UI conversation menus have no share item; only a Base UI panel opened by a
  // conversation ⋮ trigger qualifies. Angular panels keep the share-button rule above.
  return (
    isSelfContainedRoleMenu(menuPanel) &&
    CONVERSATION_MENU_TRIGGER_TEST_IDS.has(triggerTestId) &&
    menuContent.querySelector(MENU_ITEM_SELECTOR) !== null
  );
}

/**
 * The expanded trigger, or for a Base UI panel only, the ⋮ trigger the person just
 * clicked when Gemini has not linked it yet. Angular panels never borrow a trigger.
 */
function resolveConversationMenuTrigger(
  menuPanel: HTMLElement,
  knownTrigger?: HTMLElement | null,
): HTMLElement | null {
  const expanded = resolveExpandedMenuTrigger(menuPanel);
  if (expanded) return expanded;
  if (!knownTrigger?.isConnected || !isSelfContainedRoleMenu(menuPanel)) return null;
  return knownTrigger;
}

export function getConversationMenuContext(
  menuPanel: HTMLElement,
  knownTrigger?: HTMLElement | null,
): ConversationMenuContext | null {
  if (!isConversationMenuPanel(menuPanel, knownTrigger)) return null;
  const trigger = resolveConversationMenuTrigger(menuPanel, knownTrigger);
  return {
    menuType: trigger && isSidebarConversationTrigger(trigger) ? 'sidebar' : 'top',
    trigger,
  };
}

function isResponseMenuTrigger(trigger: HTMLElement | null): boolean {
  return trigger?.getAttribute('data-test-id') === RESPONSE_MORE_MENU_TRIGGER_TEST_ID;
}

export function isResponseMenuPanel(menuPanel: HTMLElement): boolean {
  if (!isMenuPanel(menuPanel)) return false;
  if (menuPanel.classList.contains('gds-mode-switch-menu')) return false;

  const menuContent = findMenuContent(menuPanel);
  if (!menuContent) return false;
  if (hasDeepResearchReportMarkers(menuContent)) return false;
  if (usesOnlineMenuPanel(menuPanel) && !associatedMenuTrigger(menuPanel)) return false;

  const trigger = resolveExpandedMenuTrigger(menuPanel);
  if (isResponseMenuTrigger(trigger)) return true;

  // Fallback for cases where panel/trigger linkage is not exposed during async menu rendering.
  const hasDocsAction = !!findMenuButtonByIcon(menuContent, 'docs');
  const hasGmailAction = !!findMenuButtonByIcon(menuContent, 'gmail');
  const hasLegalReportAction = !!findMenuButtonByIcon(menuContent, 'flag');
  return hasDocsAction && (hasGmailAction || hasLegalReportAction);
}

export function getResponseMenuContext(menuPanel: HTMLElement): ResponseMenuContext | null {
  if (!isResponseMenuPanel(menuPanel)) return null;
  return { trigger: resolveExpandedMenuTrigger(menuPanel) };
}

export function injectConversationMenuExportButton(
  menuPanel: HTMLElement,
  options: ConversationMenuExportOptions,
): HTMLElement | null {
  if (!isConversationMenuPanel(menuPanel)) return null;
  const menuContent = findMenuContent(menuPanel);
  if (!menuContent) return null;

  const existing = menuContent.querySelector(`.${MENU_BUTTON_CLASS}`) as HTMLElement | null;
  if (existing) {
    if (!usesOnlineMenuPanel(menuPanel) || isOnlineMenuActionCurrent(existing)) {
      updateButtonLabelAndTooltip(existing, options.label, options.tooltip);
      return existing;
    }
    retireOnlineMenuAction(existing);
    existing.remove();
  }

  const button = createMenuItemButton({
    ...options,
    menuContent,
    menuPanel,
    injectedClassName: MENU_BUTTON_CLASS,
    iconName: 'download',
    excludedClassNames: ['gv-move-to-folder-btn', RESPONSE_MENU_BUTTON_CLASS],
  });
  if (!button) return null;
  const pinButton = menuContent.querySelector('[data-test-id="pin-button"]');
  if (pinButton && pinButton.parentElement === menuContent) {
    if (pinButton.nextSibling) {
      menuContent.insertBefore(button, pinButton.nextSibling);
    } else {
      menuContent.appendChild(button);
    }
  } else if (menuContent.firstChild) {
    menuContent.insertBefore(button, menuContent.firstChild);
  } else {
    menuContent.appendChild(button);
  }

  return button;
}

/** Remove every export item injected into a menu that is still open. */
export function removeExportMenuItems(root: ParentNode = document): void {
  retireOnlineMenuActions(EXPORT_MENU_ITEMS, root);
  root.querySelectorAll(EXPORT_MENU_ITEMS).forEach((item) => item.remove());
}

/**
 * The Share & Export menu of an open Deep Research report. While the report is
 * open, conversation export lives here instead of in the floating toolbar.
 */
export function isReportMenuPanel(menuPanel: HTMLElement): boolean {
  if (!isMenuPanel(menuPanel) || !isDeepResearchReportOpen(menuPanel.ownerDocument)) return false;
  // A conversation menu that also exports to Docs keeps its own item.
  if (isConversationMenuPanel(menuPanel)) return false;
  return isDeepResearchReportMenuPanel(menuPanel);
}

/** Adds conversation export to a report's Share & Export menu, ahead of the report's own items. */
export function injectReportMenuExportButton(
  menuPanel: HTMLElement,
  options: ConversationMenuExportOptions,
): HTMLElement | null {
  if (!isReportMenuPanel(menuPanel)) return null;
  const menuContent = findMenuContent(menuPanel);
  if (!menuContent) return null;

  const existing = menuContent.querySelector<HTMLElement>(`.${REPORT_MENU_BUTTON_CLASS}`);
  if (existing) {
    updateButtonLabelAndTooltip(existing, options.label, options.tooltip);
    return existing;
  }

  const button = createMenuItemFromNativeTemplate({
    menuContent,
    injectedClassName: REPORT_MENU_BUTTON_CLASS,
    iconName: 'download',
    label: options.label,
    tooltip: options.tooltip,
    // Share opens a submenu; the report's own items carry their own labels.
    excludedClassNames: [
      'share-button',
      MENU_BUTTON_CLASS,
      RESPONSE_MENU_BUTTON_CLASS,
      'gv-deep-research-download',
      'gv-deep-research-save-report',
    ],
  });
  if (!button) return null;
  // No conversation or reply trigger opens this menu, so the online trigger
  // check the other items use cannot pass here. The item only has to still be
  // in the open menu.
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!menuPanel.isConnected || !menuPanel.contains(button)) return;
    options.onClick();
    closeMenuOverlay(menuPanel);
  });
  // The report's items append themselves, so they always follow this one.
  const reportItem = menuContent.querySelector(DEEP_RESEARCH_MENU_ITEMS);
  if (reportItem?.parentElement === menuContent) {
    menuContent.insertBefore(button, reportItem);
  } else {
    menuContent.appendChild(button);
  }
  return button;
}

export function injectConversationMenuMoveToFolderButton(
  menuPanel: HTMLElement,
  options: ConversationMenuExportOptions,
  knownTrigger?: HTMLElement | null,
): HTMLElement | null {
  if (!isConversationMenuPanel(menuPanel, knownTrigger)) return null;
  const menuContent = findMenuContent(menuPanel);
  if (!menuContent) return null;

  const existing = menuContent.querySelector(
    `.${MOVE_TO_FOLDER_BUTTON_CLASS}`,
  ) as HTMLElement | null;
  if (existing) {
    if (!usesOnlineMenuPanel(menuPanel) || isOnlineMenuActionCurrent(existing)) {
      updateButtonLabelAndTooltip(existing, options.label, options.tooltip);
      return existing;
    }
    retireOnlineMenuAction(existing);
    existing.remove();
  }

  const button = createMenuItemButton({
    ...options,
    menuContent,
    menuPanel,
    injectedClassName: MOVE_TO_FOLDER_BUTTON_CLASS,
    iconName: 'folder_open',
    excludedClassNames: [MENU_BUTTON_CLASS, RESPONSE_MENU_BUTTON_CLASS],
  });
  if (!button) return null;

  // Place after the export button when present, otherwise after the pin button,
  // keeping our two injected items grouped near the top of the native menu.
  const exportButton = menuContent.querySelector(`.${MENU_BUTTON_CLASS}`) as HTMLElement | null;
  const pinButton = menuContent.querySelector('[data-test-id="pin-button"]') as HTMLElement | null;
  const anchor =
    exportButton && exportButton.parentElement === menuContent
      ? exportButton
      : pinButton && pinButton.parentElement === menuContent
        ? pinButton
        : null;
  if (anchor) {
    if (anchor.nextSibling) {
      menuContent.insertBefore(button, anchor.nextSibling);
    } else {
      menuContent.appendChild(button);
    }
  } else if (menuContent.firstChild) {
    menuContent.insertBefore(button, menuContent.firstChild);
  } else {
    menuContent.appendChild(button);
  }

  return button;
}

export function injectResponseMenuExportButton(
  menuPanel: HTMLElement,
  options: ConversationMenuExportOptions,
): HTMLElement | null {
  if (!isResponseMenuPanel(menuPanel)) return null;
  const menuContent = findMenuContent(menuPanel);
  if (!menuContent) return null;

  const existing = menuContent.querySelector(
    `.${RESPONSE_MENU_BUTTON_CLASS}`,
  ) as HTMLElement | null;
  if (existing) {
    if (!usesOnlineMenuPanel(menuPanel) || isOnlineMenuActionCurrent(existing)) {
      updateButtonLabelAndTooltip(existing, options.label, options.tooltip);
      return existing;
    }
    retireOnlineMenuAction(existing);
    existing.remove();
  }

  const button = createMenuItemButton({
    ...options,
    menuContent,
    menuPanel,
    injectedClassName: RESPONSE_MENU_BUTTON_CLASS,
    iconName: 'download',
    excludedClassNames: [MENU_BUTTON_CLASS, 'gv-move-to-folder-btn'],
  });
  if (!button) return null;

  const exportToDocsButton = findMenuButtonByIcon(menuContent, 'docs');
  if (exportToDocsButton && exportToDocsButton.parentElement === menuContent) {
    if (exportToDocsButton.nextSibling) {
      menuContent.insertBefore(button, exportToDocsButton.nextSibling);
    } else {
      menuContent.appendChild(button);
    }
  } else if (menuContent.firstChild) {
    menuContent.insertBefore(button, menuContent.firstChild);
  } else {
    menuContent.appendChild(button);
  }

  return button;
}

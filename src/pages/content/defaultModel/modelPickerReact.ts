/**
 * The model menu on Gemini's React interface (#1113), found by ARIA alone.
 *
 * UNVERIFIED against the real React DOM: the reporter's picks show only the
 * trigger (`[data-test-id="bard-mode-menu-button"][aria-haspopup="menu"]`,
 * shared with the Angular page, in the form that holds the Lexical prompt
 * input). The open menu's markup is not known, so this path assumes only what
 * a WAI-ARIA menu button promises: while the trigger is expanded, its menu is
 * a `[role="menu"]`, named by the trigger's `aria-controls` or, failing that,
 * the only open menu on the page. Base UI portals it to the body, so nothing
 * here relies on it sitting near the trigger. Anything else missing makes the
 * path find nothing, and the Angular path is never consulted through it: a
 * menu inside one of Gemini's Angular containers is not a React menu.
 */

const MENU = '[role="menu"]';
const GROUP = '[role="group"]';
/** The React composer's prompt input; its form also holds the model trigger. */
const REACT_PROMPT_INPUT = '[data-test-id="prompt-input"][data-lexical-editor="true"]';
const STAR = '.gv-default-star-btn';

/** The trigger sits in the React composer, not in Angular's input area. */
export function isReactPickerTrigger(trigger: HTMLElement | null): trigger is HTMLElement {
  return Boolean(trigger?.closest('form')?.querySelector(REACT_PROMPT_INPUT));
}

/**
 * The menu the React trigger has open, or null. `angularContainers` is the
 * packaged container selector: a menu inside one is Angular's.
 */
export function findReactModelMenu(
  trigger: HTMLElement | null,
  angularContainers: string,
): HTMLElement | null {
  if (!isReactPickerTrigger(trigger) || trigger.getAttribute('aria-expanded') !== 'true') {
    return null;
  }
  const isReact = (menu: HTMLElement | null): menu is HTMLElement =>
    Boolean(menu?.isConnected && !menu.closest(angularContainers) && !menu.contains(trigger));
  const controlsId = trigger.getAttribute('aria-controls');
  const controlled = controlsId ? document.getElementById(controlsId) : null;
  if (controlled) {
    const menu = controlled.matches(MENU)
      ? controlled
      : (controlled.querySelector<HTMLElement>(MENU) ?? controlled.closest<HTMLElement>(MENU));
    return isReact(menu) ? menu : null;
  }
  // No usable aria-controls: accept the popup only when it is the one open menu.
  const menus = Array.from(document.querySelectorAll<HTMLElement>(MENU)).filter(isReact);
  return menus.length === 1 ? menus[0] : null;
}

/**
 * The model rows of a React menu: no submenu openers, and when the rows are
 * grouped (a model group, then perhaps a thinking level group), the first
 * group only, so a thinking level never gets a model star.
 */
export function reactModelItems(menu: HTMLElement, itemSelector: string): HTMLElement[] {
  const items = Array.from(menu.querySelectorAll<HTMLElement>(itemSelector)).filter(
    (item) =>
      !item.hasAttribute('aria-haspopup') &&
      item.getAttribute('aria-disabled') !== 'true' &&
      // A submenu rendered inside the menu keeps its levels out of the model rows.
      item.closest(MENU) === menu,
  );
  const groups = Array.from(menu.querySelectorAll<HTMLElement>(GROUP)).filter((group) =>
    items.some((item) => group.contains(item)),
  );
  return groups.length > 1 ? items.filter((item) => groups[0].contains(item)) : items;
}

/**
 * A React row's name: its first visible text, skipping icon glyphs (which
 * Gemini marks aria-hidden) and Voyager's own star. A row that reads
 * "Pro" then a description yields "Pro".
 */
export function readReactItemLabel(item: HTMLElement): string {
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim();
    if (!text) continue;
    const skipped = node.parentElement?.closest(`[aria-hidden="true"], ${STAR}`);
    if (skipped && item.contains(skipped)) continue;
    return text;
  }
  return '';
}

/**
 * Close the React menu. Base UI dismisses on an outside press or Escape, not
 * on the synthetic body click the Angular path sends, and a second Escape is
 * harmless, so this dispatches Escape on the open menu only.
 */
export function closeReactModelMenu(trigger: HTMLElement | null, angularContainers: string): void {
  const menu = findReactModelMenu(trigger, angularContainers);
  if (!menu) return;
  menu.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    }),
  );
}

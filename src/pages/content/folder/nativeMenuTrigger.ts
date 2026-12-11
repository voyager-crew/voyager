import { isSelfContainedRoleMenu } from '../export/menuTargets';
import { NATIVE_ACTION_TIMING, menuDebug } from './nativeMenuShared';
import { isVoyagerOwned } from './nativeOwnership';
import { isReactSidebarRow } from './reactSidebar';

/**
 * Opens a row's ⋮ menu and keeps the popup that trigger owns. A Base UI popup
 * is bound to its trigger (aria-controls, or the single new menu nobody else
 * claims), so later steps search and dismiss only that popup.
 */

const MORE_BUTTON_SELECTOR = '[data-test-id="actions-menu-button"]';
const STEALTH_CLASS = 'gv-conversation-archived-stealth';
/** Set on the owned React popup while folder rename drives it, so only that popup is hidden. */
const RENAME_PENDING_ATTR = 'data-gv-rename-pending';

interface TriggerSession {
  /** Base UI menus mounted before the click; a popup that was already open is never ours. */
  menusBefore: Set<HTMLElement>;
  /** The row is positively Gemini's React sidebar, so document-wide Angular lookups never apply. */
  react: boolean;
  owned: HTMLElement | null;
}

const sessions = new WeakMap<HTMLElement, TriggerSession>();

export function controlledIds(el: Element): string[] {
  return `${el.getAttribute('aria-controls') ?? ''} ${el.getAttribute('aria-owns') ?? ''}`
    .split(/\s+/)
    .filter(Boolean);
}

/** Whether `el` or an ancestor has `id` (ids from React's useId hold `:`, so no selector). */
function isWithinId(el: Element, id: string): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.id === id) return true;
  }
  return false;
}

/** Open Base UI menu popups that are Gemini's, not Voyager's. */
export function openBaseUiMenus(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]')).filter(
    (panel) => isSelfContainedRoleMenu(panel) && !isVoyagerOwned(panel),
  );
}

/** Whether some other control claims `panel` (names it, or is the one expanded popup trigger). */
function claimedByAnother(panel: HTMLElement, trigger: HTMLElement): boolean {
  for (const el of document.querySelectorAll<HTMLElement>('[aria-controls], [aria-owns]')) {
    if (el !== trigger && panel.id && controlledIds(el).includes(panel.id)) return true;
  }
  return Array.from(
    document.querySelectorAll<HTMLElement>('[aria-haspopup][aria-expanded="true"]'),
  ).some((el) => el !== trigger && !isVoyagerOwned(el));
}

/** Base UI marks its open trigger; without that mark no popup is linked to it. */
function isExpanded(trigger: HTMLElement): boolean {
  return trigger.isConnected && trigger.getAttribute('aria-expanded') === 'true';
}

function findOwnedPanel(trigger: HTMLElement, session: TriggerSession): HTMLElement | null {
  if (!isExpanded(trigger)) return null;
  for (const id of controlledIds(trigger)) {
    const named = document.getElementById(id);
    if (!named || isVoyagerOwned(named)) continue;
    const panel = isSelfContainedRoleMenu(named)
      ? named
      : Array.from(named.querySelectorAll<HTMLElement>('[role="menu"]')).find((menu) =>
          isSelfContainedRoleMenu(menu),
        );
    if (panel) return panel;
  }
  if (controlledIds(trigger).length > 0) return null;
  const fresh = openBaseUiMenus().filter((panel) => !session.menusBefore.has(panel));
  if (fresh.length !== 1 || claimedByAnother(fresh[0], trigger)) return null;
  return fresh[0];
}

/**
 * The Base UI popup `trigger` opened: the panel, null while none is bound yet,
 * or `lost` once the bound popup closed or another trigger took over.
 */
export function ownedBaseUiMenu(trigger: HTMLElement): HTMLElement | null | 'lost' {
  const session = sessions.get(trigger);
  if (!session) return null;
  const owned = session.owned;
  if (owned) {
    const ids = controlledIds(trigger);
    if (
      !owned.isConnected ||
      !isExpanded(trigger) ||
      (ids.length > 0 && !ids.some((id) => isWithinId(owned, id)))
    ) {
      return 'lost';
    }
    return owned;
  }
  session.owned = findOwnedPanel(trigger, session);
  return session.owned;
}

/** Whether `trigger` belongs to a row recognised as Gemini's React sidebar. */
export function isReactMenuTrigger(trigger: HTMLElement): boolean {
  return sessions.get(trigger)?.react ?? false;
}

/** Closes only the popup `trigger` owns: Escape to it, then its own trigger if still open. */
export function closeOwnedMenu(trigger: HTMLElement): boolean {
  const panel = ownedBaseUiMenu(trigger);
  if (!panel || panel === 'lost') return false;
  panel.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    }),
  );
  if (panel.isConnected && trigger.getAttribute('aria-expanded') === 'true') trigger.click();
  menuDebug('log', 'Closed the Base UI menu owned by the row trigger');
  return true;
}

/** Hides the popup a React row's trigger owns while rename clicks through it (no menu flash). */
export function markOwnedMenuRenaming(trigger: HTMLElement): void {
  const panel = ownedBaseUiMenu(trigger);
  if (panel && panel !== 'lost' && isReactMenuTrigger(trigger)) {
    panel.setAttribute(RENAME_PENDING_ATTR, '');
  }
}

/**
 * Waits (capped) until the popup `trigger` owns unmounts, so hiding its row
 * never moves it; a popup still mounted afterwards is shown again.
 */
export async function waitForOwnedMenuClose(trigger: HTMLElement, timeoutMs = 350): Promise<void> {
  const panel = sessions.get(trigger)?.owned;
  if (panel?.isConnected) await waitForDisconnect(panel, timeoutMs);
  panel?.removeAttribute(RENAME_PENDING_ATTR);
}

function waitForDisconnect(panel: HTMLElement, timeoutMs = 350): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      resolve();
    };
    const observer = new MutationObserver(() => {
      if (!panel.isConnected) finish();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(finish, timeoutMs);
  });
}

/**
 * The ⋮ button of a native conversation row. In Gemini's lr26 layout it is
 * rendered inside the row host; the sibling-container and `<li>` lookups serve
 * older layouts.
 */
function locateMoreButton(conversationEl: HTMLElement): HTMLElement | null {
  const inside = conversationEl.querySelector<HTMLElement>(MORE_BUTTON_SELECTOR);
  if (inside) return inside;

  const actionsContainer = conversationEl.parentElement?.querySelector(
    '.conversation-actions-container',
  );
  const sibling = actionsContainer?.querySelector<HTMLElement>(MORE_BUTTON_SELECTOR);
  if (sibling) return sibling;

  return conversationEl.closest('li')?.querySelector<HTMLElement>(MORE_BUTTON_SELECTOR) ?? null;
}

/**
 * Gemini's React sidebar only mounts a row's trailing ⋮ button while the row
 * is hovered/focused. Dispatch hover events on the row (and its link) so React
 * renders `[data-test-id="actions-menu-button"]`.
 */
function revealRowActions(conversationEl: HTMLElement): void {
  const PointerCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  const targets: HTMLElement[] = [conversationEl];
  const link = conversationEl.querySelector<HTMLElement>('a');
  if (link) targets.push(link);
  for (const target of targets) {
    target.dispatchEvent(new PointerCtor('pointerover', { bubbles: true }));
    target.dispatchEvent(new PointerCtor('pointerenter', { bubbles: false }));
    target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    target.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    target.dispatchEvent(new PointerCtor('pointermove', { bubbles: true }));
  }
}

function waitForMoreButton(
  conversationEl: HTMLElement,
  isCurrent: () => boolean,
  signal: AbortSignal | undefined,
  reveal: boolean,
): Promise<HTMLElement | null> {
  if (!isCurrent() || signal?.aborted) return Promise.resolve(null);
  const step = NATIVE_ACTION_TIMING.BUTTON_CHECK_INTERVAL;
  const maxWait = NATIVE_ACTION_TIMING.MAX_BUTTON_WAIT_TIME;

  return new Promise<HTMLElement | null>((resolve) => {
    let elapsed = 0;
    let timer: number | null = null;
    const finish = (button: HTMLElement | null) => {
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(button);
    };
    const look = (): boolean => {
      if (!isCurrent()) {
        finish(null);
        return true;
      }
      const found = locateMoreButton(conversationEl);
      if (found) finish(found);
      return !!found;
    };
    const onAbort = () => finish(null);
    const observer = new MutationObserver(() => void look());
    observer.observe(conversationEl, { childList: true, subtree: true });
    signal?.addEventListener('abort', onAbort, { once: true });

    const scheduleNext = () => {
      timer = window.setTimeout(() => {
        timer = null;
        elapsed += step;
        if (reveal && isCurrent()) revealRowActions(conversationEl);
        if (look()) return;
        if (elapsed >= maxWait) {
          finish(null);
          return;
        }
        scheduleNext();
      }, step);
    };
    if (!look()) scheduleNext();
  });
}

/**
 * Finds and clicks a row's ⋮ button. The sidebar virtualizes rows, so a row
 * scrolled far away may not have mounted its trailing actions: scroll it into
 * view (React rows: reveal hover-mounted actions) and wait briefly.
 */
export async function clickMoreButton(
  conversationEl: HTMLElement,
  isCurrent: () => boolean,
  signal?: AbortSignal,
): Promise<HTMLElement | null> {
  if (!isCurrent()) return null;
  const react = isReactSidebarRow(conversationEl);
  let moreButton = locateMoreButton(conversationEl);
  if (!moreButton) {
    if (!conversationEl.classList.contains(STEALTH_CLASS)) {
      try {
        conversationEl.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      } catch {
        /* scrollIntoView may throw in some embedded contexts — ignore */
      }
    }
    if (react) revealRowActions(conversationEl);
    moreButton = await waitForMoreButton(conversationEl, isCurrent, signal, react);
  }

  if (!isCurrent()) return null;
  if (moreButton) {
    // Gemini's gem-nav-list-item rows put the test id on a <gem-icon-button>
    // host, while the menu trigger listens on the <button> inside it (#1157).
    const trigger = moreButton.matches('button')
      ? moreButton
      : (moreButton.querySelector<HTMLElement>('button') ?? moreButton);
    sessions.set(trigger, { menusBefore: new Set(openBaseUiMenus()), react, owned: null });
    trigger.click();
    menuDebug('log', 'Clicked more button');
    return trigger;
  }
  console.warn(
    '[FolderManager] Could not locate actions-menu-button inside conversation host. ' +
      'Gemini sidebar DOM may have changed.',
    conversationEl,
  );
  return null;
}

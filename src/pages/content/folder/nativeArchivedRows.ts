import { remoteGeminiActionsContainer } from '@/core/gemini/sidebar/actions';
import { GEMINI_PACKAGED_SIDEBAR_SELECTORS } from '@/core/gemini/sidebar/packaged';

import { extractConversationId } from './nativeConversationIds';
import { openBaseUiMenus } from './nativeMenuTrigger';
import { isReactSidebarRow } from './reactSidebar';
import {
  isPackagedNativeConversationRow,
  packagedConversationRoot,
} from './sidebarConversationQueries';

const ARCHIVED_CLASS = 'gv-conversation-archived';
const ARCHIVED_ACTIONS_CLASS = 'gv-conversation-archived-actions';
const ARCHIVED_STEALTH_CLASS = 'gv-conversation-archived-stealth';
const LEGACY_ACTIONS_PROBE_TTL_MS = 1000;
/** Cap on waiting for a closing Base UI menu before a React row is hidden anyway. */
const MENU_CLOSE_WAIT_MS = 350;

type NativeArchivedRowsOptions = {
  getSidebar(): HTMLElement | null;
  /** The hide-archived setting: hide native rows already filed in a folder. */
  isHidingArchived(): boolean;
  /** `pass` shares one membership lookup across the rows of one sweep. */
  isInFolders(conversationId: string, pass: object): boolean;
  /** A row the setting just hid (it was visible before this apply). */
  onRowHidden?(row: HTMLElement): void;
};

/** Hides Gemini's native sidebar rows for chats already filed in a folder (hide-archived). */
export class NativeArchivedRows {
  // Cached result of the legacy `.conversation-actions-container` layout
  // probe — see `hasLegacyActionsContainer` (issue #753).
  private legacyActionsProbe: { present: boolean; at: number } | null = null;
  /** One deferred hide per React row, cancelled when that row is revealed or re-applied. */
  private readonly pendingHides = new Map<HTMLElement, () => void>();
  /** Active reveals per React row; the row is hidden again only when the last one ends. */
  private readonly reveals = new Map<HTMLElement, { count: number; restore: () => void }>();

  constructor(private readonly options: NativeArchivedRowsOptions) {}

  /** Teardown: drops every deferred hide (observer and timer) and reveal count. */
  stop(): void {
    for (const cancel of Array.from(this.pendingHides.values())) cancel();
    this.pendingHides.clear();
    this.reveals.clear();
  }

  /** Applies the setting to every native row. */
  applyAll(rows: Iterable<Element>): void {
    const pass = {}; // one membership lookup for every row
    for (const row of rows) this.apply(row as HTMLElement, pass);
  }

  /** Applies the setting to a single native conversation row. */
  apply(conv: HTMLElement, pass: object): void {
    if (!isPackagedNativeConversationRow(conv)) return;
    if (!this.options.isHidingArchived()) {
      if (
        conv.classList.contains(ARCHIVED_CLASS) ||
        this.actionsContainerOf(conv)?.classList.contains(ARCHIVED_ACTIONS_CLASS)
      ) {
        this.setArchived(conv, false);
      }
      return;
    }
    const wasArchived = conv.classList.contains(ARCHIVED_CLASS);
    const isArchived = this.options.isInFolders(extractConversationId(conv), pass);
    this.setArchived(conv, isArchived);
    if (isArchived && !wasArchived) this.options.onRowHidden?.(conv);
  }

  /** Shows a hidden row while its native menu is used; the returned function hides it again. */
  reveal(conversationEl: HTMLElement): () => void {
    const react = isReactSidebarRow(conversationEl);
    const active = this.reveals.get(conversationEl);
    if (react && active) {
      // Join the reveal already showing this row; the last one to end hides it.
      active.count += 1;
      return this.endReveal(conversationEl);
    }
    // A hide still waiting on an earlier menu must not fire during this rename.
    const hadPendingHide = this.cancelPendingHide(conversationEl);
    const wasArchived = conversationEl.classList.contains(ARCHIVED_CLASS);
    const actionsContainer = this.actionsContainerOf(conversationEl);
    const wereActionsArchived =
      actionsContainer?.classList.contains(ARCHIVED_ACTIONS_CLASS) ?? false;
    if (!wasArchived && !wereActionsArchived && !hadPendingHide) return () => {};

    conversationEl.classList.remove(ARCHIVED_CLASS);
    // React mounts the ⋮ only on a laid-out row: cloak it in place of scrolling to it.
    // Angular keeps scrolling the plainly revealed row into view.
    if (react) conversationEl.classList.add(ARCHIVED_STEALTH_CLASS);
    actionsContainer?.classList.remove(ARCHIVED_ACTIONS_CLASS);
    const restore = () => {
      if (this.options.isHidingArchived()) {
        this.setArchived(conversationEl, true);
      } else {
        conversationEl.classList.remove(ARCHIVED_STEALTH_CLASS);
      }
    };
    if (!react) return restore;
    this.reveals.set(conversationEl, { count: 1, restore });
    return this.endReveal(conversationEl);
  }

  /** One end of a React row's reveal; the row is restored once the last active reveal ends. */
  private endReveal(conv: HTMLElement): () => void {
    let ended = false;
    return () => {
      const active = this.reveals.get(conv);
      if (ended || !active) return;
      ended = true;
      active.count -= 1;
      if (active.count > 0) return;
      this.reveals.delete(conv);
      active.restore();
    };
  }

  private setArchived(conv: HTMLElement, isArchived: boolean): void {
    // A refresh must not hide a React row while a reveal is still using it.
    if (isArchived && this.reveals.has(conv)) return;
    this.cancelPendingHide(conv);
    if (isArchived && isReactSidebarRow(conv)) {
      const openMenus = openBaseUiMenus();
      if (openMenus.length > 0) {
        this.deferHide(conv, openMenus);
        return;
      }
    }
    conv.classList.remove(ARCHIVED_STEALTH_CLASS);
    conv.classList.toggle(ARCHIVED_CLASS, isArchived);
    this.actionsContainerOf(conv)?.classList.toggle(ARCHIVED_ACTIONS_CLASS, isArchived);
  }

  /** Cancels `conv`'s deferred hide; true when one was pending. */
  private cancelPendingHide(conv: HTMLElement): boolean {
    const cancel = this.pendingHides.get(conv);
    cancel?.();
    return !!cancel;
  }

  /**
   * Hides a React row only after the open Base UI menus unmount (capped), so a
   * closing menu anchored to it never jumps to `(0, 0)`.
   */
  private deferHide(conv: HTMLElement, menus: HTMLElement[]): void {
    const stop = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      this.pendingHides.delete(conv);
    };
    const hide = () => {
      stop();
      conv.classList.remove(ARCHIVED_STEALTH_CLASS);
      if (
        !conv.isConnected ||
        !this.options.isHidingArchived() ||
        !this.options.isInFolders(extractConversationId(conv), {})
      ) {
        return;
      }
      conv.classList.add(ARCHIVED_CLASS);
      this.actionsContainerOf(conv)?.classList.add(ARCHIVED_ACTIONS_CLASS);
    };
    const observer = new MutationObserver(() => {
      if (menus.every((menu) => !menu.isConnected)) hide();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(hide, MENU_CLOSE_WAIT_MS);
    this.pendingHides.set(conv, stop);
  }

  /**
   * `.conversation-actions-container` only exists in Gemini's legacy sidebar
   * layout (lr26 renders the actions button INSIDE the conversation host).
   * Probing per row turned every sidebar-open burst into an O(N²) scan —
   * issue #753 — so probe the root once and cache the answer briefly.
   */
  private hasLegacyActionsContainer(): boolean {
    const now = performance.now();
    if (this.legacyActionsProbe && now - this.legacyActionsProbe.at < LEGACY_ACTIONS_PROBE_TTL_MS) {
      return this.legacyActionsProbe.present;
    }
    const present =
      packagedConversationRoot(this.options.getSidebar()).querySelector(
        GEMINI_PACKAGED_SIDEBAR_SELECTORS.actionsContainer,
      ) !== null;
    this.legacyActionsProbe = { present, at: now };
    return present;
  }

  private actionsContainerOf(conversationEl: HTMLElement): HTMLElement | null {
    const repaired = remoteGeminiActionsContainer(conversationEl);
    if (repaired) return repaired;
    // When no legacy actions container exists anywhere under the conversation
    // root, neither the sibling walk nor the parent querySelector below can
    // match — skip both (issue #753).
    if (!this.hasLegacyActionsContainer()) return null;

    const parent = conversationEl.parentElement;
    if (!parent) return null;

    let sibling = conversationEl.nextElementSibling;
    while (sibling) {
      if (
        sibling instanceof HTMLElement &&
        sibling.matches(GEMINI_PACKAGED_SIDEBAR_SELECTORS.actionsContainer)
      ) {
        return sibling;
      }
      sibling = sibling.nextElementSibling;
    }

    return parent.querySelector<HTMLElement>(GEMINI_PACKAGED_SIDEBAR_SELECTORS.actionsContainer);
  }
}

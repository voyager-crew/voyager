/**
 * "Move to folder" in a site's own sidebar row menu, from the `rowMenu` part of
 * its `folders` section (`sites/sections/foldersData.ts`): the row's menu
 * `trigger` (inside a row), the open `menu` (anywhere in the page) and its
 * `item`s, the `template` item the entry is cloned from (else the first one
 * without a submenu), where the entry goes (`after`), the site's own wiring
 * attributes to `strip`, and the `iconHolder` whose glyph the folder icon
 * replaces. The entry itself is `moveMenuEntry.ts`'s clone.
 *
 * `open: "press"` (Claude): the menu is portaled to `body` and older triggers
 * never flip aria-expanded. Follow the pressed row only while its trigger
 * still belongs to the same conversation.
 *
 * `open: "expanded"` (ChatGPT's Radix menu): the row's trigger reads
 * `aria-expanded="true"` while its menu is open, which the sidebar pass sees
 * (the section observes the attribute), so each pass looks for that trigger's
 * menu, a few frames longer while the menu renders after its trigger.
 * `rename` is `rowRename.ts`.
 */
import type { ConversationReference } from '@/core/types/folder';
import type { FoldersRowMenu } from '@/features/plugins/sites/sections/foldersData';

import { MenuCloseWait, buildMenuEntry, wireMenuKeyboard } from './moveMenuEntry';
import { SUBMENU_ITEM, closeMenu, itemsOf, menuOf } from './rowMenuDom';
import type { SectionDom } from './sectionDom';
import type { SidebarConversation, SiteMoveMenu, SiteMoveMenuOptions } from './types';

/** Frames to look for the menu a press in the sidebar opens. */
const MENU_WAIT_FRAMES = 20;
/** Frames to wait for the menu of an expanded trigger, which may render after it. */
const EXPANDED_MENU_WAIT_FRAMES = 10;
const OPENING_EVENTS = ['pointerdown', 'click', 'keydown', 'contextmenu'] as const;

/** What a row menu needs of its site besides the `rowMenu` recipe. */
export interface RowMenuSite {
  readonly dom: Pick<SectionDom, 'rowOf' | 'rowElement' | 'title'>;
  /** Marks an entry; its value is the bare id of the row it files. */
  readonly entryAttribute: string;
  readonly rowSelector: string;
  /** The stored folder id of a bare route id. */
  storedId(id: string): string;
}

/**
 * The site sizes its own glyph through `holder` (Claude's `[data-cds="Icon"]`
 * span, from its font size); the folder icon takes that size in its place.
 */
function fitIcon(entry: HTMLElement, holderSelector: string, doc: Document): void {
  const holder = entry.querySelector<HTMLElement>(holderSelector);
  const icon = entry.querySelector('svg');
  if (!holder || !icon) return;
  const span = doc.createElement('span');
  span.setAttribute('aria-hidden', 'true');
  span.setAttribute('style', holder.getAttribute('style') ?? '');
  span.style.display = 'inline-flex';
  icon.setAttribute('width', '1em');
  icon.setAttribute('height', '1em');
  span.append(icon);
  holder.replaceWith(span);
}

/** Where the entry goes among `items`; `null` when the menu has none. */
function placementOf(spec: FoldersRowMenu, items: readonly HTMLElement[]): HTMLElement | null {
  const submenus = items.filter((item) => item.matches(SUBMENU_ITEM));
  const last = items.at(-1) ?? null;
  if (spec.after === 'firstSubmenu') return submenus[0] ?? last;
  if (spec.after === 'lastSubmenu') return submenus.at(-1) ?? last;
  return last;
}

/** The entries a row menu adds, one per open menu, each for the row that menu belongs to. */
abstract class RowMenuEntries implements SiteMoveMenu {
  protected readonly closeWait: MenuCloseWait;
  /** Entries this menu added, each with the removal of its listener on the site's menu. */
  private readonly entries = new Map<Element, () => void>();

  constructor(
    protected readonly spec: FoldersRowMenu,
    protected readonly site: RowMenuSite,
    protected readonly options: SiteMoveMenuOptions,
    protected readonly doc: Document,
  ) {
    this.closeWait = new MenuCloseWait(doc);
  }

  abstract check(sidebar: HTMLElement | null): boolean;

  dispose(): void {
    this.closeWait.cancel();
    for (const entry of this.entries.keys()) this.drop(entry);
  }

  /** Removes `entry` and, when it is one of ours, its listener on the menu the site keeps. */
  private drop(entry: Element): void {
    this.entries.get(entry)?.();
    this.entries.delete(entry);
    entry.remove();
  }

  /** Adds the entry to `menu` unless it already holds one for this row; true once it has one. */
  protected inject(menu: HTMLElement, row: SidebarConversation): boolean {
    const { entryAttribute } = this.site;
    for (const stale of menu.querySelectorAll(`[${entryAttribute}]`)) {
      if (this.entries.has(stale) && stale.getAttribute(entryAttribute) === row.id) return true;
      this.drop(stale);
    }
    // A menu its library unmounted took its entry along; only the listener is left to drop.
    for (const gone of this.entries.keys()) if (!gone.isConnected) this.drop(gone);
    const items = itemsOf(menu, this.spec.item);
    const template =
      (this.spec.template ? items.find((item) => item.matches(this.spec.template!)) : undefined) ??
      items.find((item) => !item.matches(SUBMENU_ITEM));
    const anchor = placementOf(this.spec, items);
    if (!template || !anchor) return false;

    const entry = buildMenuEntry(
      template,
      this.options.label(),
      entryAttribute,
      this.spec.strip ?? [],
    );
    entry.setAttribute(entryAttribute, row.id);
    if (this.spec.iconHolder) fitIcon(entry, this.spec.iconHolder, this.doc);
    const activate = (): void => {
      if (!this.entries.has(entry) || !menu.contains(entry)) return;
      // The site can replace the trigger while keeping the portal and its entry.
      const holder = row.link.isConnected
        ? row.link.closest(this.site.rowSelector)
        : this.site.dom.rowElement(row.id, this.doc);
      const owners = [...(holder?.querySelectorAll<HTMLElement>(this.spec.trigger) ?? [])].filter(
        (button) => menuOf(this.spec, button, this.doc, this.site.rowSelector) === menu,
      );
      const trigger = owners.length === 1 ? owners[0] : null;
      const current = trigger && this.site.dom.rowOf(trigger, this.doc);
      if (!trigger || current?.id !== row.id || !this.options.canFile()) {
        this.drop(entry);
        return;
      }
      const conversation: ConversationReference = {
        conversationId: this.site.storedId(current.id),
        title: this.site.dom.title(current) || this.options.untitled(),
        url: `${this.doc.location.origin}${current.path}`,
        addedAt: Date.now(),
      };
      closeMenu(menu);
      this.closeWait.run(trigger, () => this.options.onMove(conversation));
    };
    entry.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      activate();
    });
    this.entries.set(
      entry,
      wireMenuKeyboard(menu, entry, () => itemsOf(menu, this.spec.item), activate),
    );
    anchor.after(entry);
    return true;
  }
}

/** A row menu that opens without any sidebar change; see the header. */
class PressRowMenu extends RowMenuEntries {
  private frame: number | null = null;
  private framesLeft = 0;
  private listening = false;
  private pending: { trigger: HTMLElement; id: string } | null = null;

  /** The sidebar is (re)found; listen for presses that may open a row menu. */
  check(sidebar: HTMLElement | null): boolean {
    if (sidebar && !this.listening) {
      this.listening = true;
      for (const type of OPENING_EVENTS) this.doc.addEventListener(type, this.onPress, true);
    }
    return false;
  }

  override dispose(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.pending = null;
    if (this.listening) {
      for (const type of OPENING_EVENTS) this.doc.removeEventListener(type, this.onPress, true);
      this.listening = false;
    }
    super.dispose();
  }

  private readonly onPress = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const trigger =
      target.closest<HTMLElement>(this.spec.trigger) ??
      (event.type === 'contextmenu'
        ? target.closest(this.site.rowSelector)?.querySelector<HTMLElement>(this.spec.trigger)
        : null);
    if (!trigger) return;
    const row = this.site.dom.rowOf(trigger, this.doc);
    if (!row) return;
    this.pending = { trigger, id: row.id };
    this.framesLeft = MENU_WAIT_FRAMES;
    if (this.frame === null) this.frame = requestAnimationFrame(this.look);
  };

  private readonly look = (): void => {
    this.frame = null;
    if (!this.pending) return;
    const { trigger, id } = this.pending;
    const row = this.site.dom.rowOf(trigger, this.doc);
    if (row?.id === id) {
      const menu =
        this.options.canFile() && menuOf(this.spec, trigger, this.doc, this.site.rowSelector);
      if ((!menu || !this.inject(menu, row)) && --this.framesLeft > 0) {
        this.frame = requestAnimationFrame(this.look);
        return;
      }
    }
    this.pending = null;
  };
}

/** A row menu whose trigger reads `aria-expanded="true"` while it is open; see the header. */
class ExpandedRowMenu extends RowMenuEntries {
  private waitingFor: Element | null = null;
  private waitedFrames = 0;

  /**
   * Adds the entry to the open menu of the row whose trigger is expanded. True
   * asks for another pass next frame: a trigger is open but its menu is not
   * rendered yet, a wait bounded per trigger.
   */
  check(sidebar: HTMLElement | null): boolean {
    const open = this.openTrigger(sidebar);
    if (!open || !this.options.canFile()) {
      this.waitingFor = null;
      return false;
    }
    const { trigger, row } = open;
    const menu = menuOf(this.spec, trigger, this.doc);
    if (!menu) {
      if (this.waitingFor !== trigger) {
        this.waitingFor = trigger;
        this.waitedFrames = 0;
      }
      this.waitedFrames += 1;
      return this.waitedFrames <= EXPANDED_MENU_WAIT_FRAMES;
    }
    this.waitingFor = null;
    this.inject(menu, row);
    return false;
  }

  /** The expanded trigger of a conversation row in `sidebar`, with that row. */
  private openTrigger(
    sidebar: HTMLElement | null,
  ): { readonly trigger: HTMLElement; readonly row: SidebarConversation } | null {
    for (const trigger of sidebar?.querySelectorAll<HTMLElement>(this.spec.trigger) ?? []) {
      if (trigger.getAttribute('aria-expanded') !== 'true') continue;
      const row = this.site.dom.rowOf(trigger, this.doc);
      if (row) return { trigger, row };
    }
    return null;
  }
}

/** The row menu `spec` describes. */
export function createRowMenu(
  spec: FoldersRowMenu,
  site: RowMenuSite,
  options: SiteMoveMenuOptions,
  doc: Document = document,
): SiteMoveMenu {
  return spec.open === 'press'
    ? new PressRowMenu(spec, site, options, doc)
    : new ExpandedRowMenu(spec, site, options, doc);
}

import { conversationVisibility, renderedRoot } from '@/core/conversation/mounted';

import type { CatalogTimelineConfig } from './config';
import { turnSummary } from './turnHash';
import { TURN_ID_ATTR, type Marker, type MountedTurn } from './turnMerge';

/** A virtualizer owns the cells. Keep a strong reference only while a cell
 * needs its original stamp restored, and remember its key before it detaches
 * from the ancestor carrying that key. */
export class TurnBindings {
  private readonly originals = new Map<HTMLElement, string | null>();
  private readonly keys = new WeakMap<HTMLElement, string | null>();
  private readonly retired = new WeakMap<HTMLElement, WeakRef<HTMLElement>>();

  constructor(private readonly config: CatalogTimelineConfig) {}

  get root(): HTMLElement {
    return renderedRoot(document, this.config.scrollContainerSelector) ?? document.body;
  }

  private readKey(element: HTMLElement): string | null {
    for (const attribute of this.config.history?.keyAttributes ?? []) {
      const value = element.closest(`[${attribute}]`)?.getAttribute(attribute)?.trim();
      if (value) return value;
    }
    return null;
  }

  /** The prompt of a reply whose exchange renders no text bubble, and the key they share. */
  bubblelessPrompt(reply: HTMLElement): { element: HTMLElement; key: string } | null {
    const { history, turnSelector } = this.config;
    for (const attribute of history?.keyAttributes ?? []) {
      const holder = reply.closest(`[${attribute}]`);
      const key = holder?.getAttribute(attribute)?.trim();
      if (!holder || !key) continue;
      const element = holder.querySelector(turnSelector)
        ? null
        : history?.attachmentAnchor?.(holder);
      return element ? { element, key } : null;
    }
    return null;
  }

  keyOf(element: HTMLElement): string | null {
    return this.keys.get(element) ?? null;
  }

  /** Save host attributes before either merge stamps the new window. */
  bind(mounted: readonly MountedTurn[]): void {
    const active = new Set(mounted.map((turn) => turn.element));
    for (const [element, original] of this.originals) {
      if (active.has(element)) continue;
      if (original === null) element.removeAttribute(TURN_ID_ATTR);
      else element.setAttribute(TURN_ID_ATTR, original);
      this.originals.delete(element);
    }
    for (const element of active) {
      if (!this.originals.has(element))
        this.originals.set(element, element.getAttribute(TURN_ID_ATTR));
      if (this.config.history) this.keys.set(element, this.readKey(element));
    }
  }

  isMounted(element: HTMLElement): boolean {
    return this.originals.has(element);
  }

  /** An off-screen marker must never qualify as page evidence for a storage edit. */
  retire(element: HTMLElement): HTMLElement {
    if (this.retired.has(element)) return element;
    const placeholder = document.createElement('div');
    this.retired.set(placeholder, new WeakRef(element));
    if (this.config.history) this.keys.set(placeholder, this.keyOf(element));
    return placeholder;
  }

  locate(marker: Marker): HTMLElement | null {
    // A navigation hop can precede the debounced read. Verify a reinserted
    // cell's role, native key and content before using its new geometry.
    const host = marker.element.isConnected
      ? marker.element
      : this.retired.get(marker.element)?.deref();
    const isRendered = conversationVisibility();
    const selector = marker.reply ? this.config.replySelector : this.config.turnSelector;
    if (
      host?.isConnected &&
      selector &&
      host.matches(selector) &&
      this.readKey(host) === this.keyOf(marker.element) &&
      this.root.contains(host) &&
      isRendered(host) &&
      turnSummary(host) === marker.summary
    )
      return host;
    return marker.navigationKey ? this.byHistoryKey(marker.navigationKey, isRendered) : null;
  }

  private byHistoryKey(key: string, isRendered: (element: Element) => boolean): HTMLElement | null {
    const root = this.root;
    const { turnSelector, history } = this.config;
    for (const attribute of history?.keyAttributes ?? []) {
      for (const holder of Array.from(root.querySelectorAll(`[${attribute}]`))) {
        if (holder.getAttribute(attribute)?.trim() !== key) continue;
        const turn = holder.matches(turnSelector)
          ? holder
          : (holder.querySelector(turnSelector) ?? holder.closest(turnSelector));
        if (turn instanceof HTMLElement && isRendered(turn)) return turn;
        // This anchor supplies geometry for an attachment-only prompt.
        const attachment = history?.attachmentAnchor?.(holder);
        if (attachment && isRendered(attachment)) return attachment;
      }
    }
    return null;
  }
}

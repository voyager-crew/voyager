import type {
  TimelineAdapter,
  TimelineHomingPolicy,
  TimelineTimestampOwner,
  TimelineTurnSource,
  TimelineTurnSnapshot,
} from '../../TimelineAdapter';
import type { TimelineMarker } from '../../types';
import { createCatalogTimelineStoragePolicy } from './CatalogTimelineStorage';
import { CatalogTurnOwnership } from './CatalogTurnOwnership';
import type { CatalogTimelineConfig } from './config';
import { starConversationId } from './conversationId';
import { type HistoryLoader, startHistoryLoader } from './historyLoader';
import { HistoryMerge } from './historyMerge';
import { mountedTurnsWithLaterReplies } from './laterReplies';
import type { CatalogSendTimestamps } from './sendTimestamps';
import { turnSummary } from './turnHash';
import { type Marker, type MountedTurn, mergeMountedTurns, rememberedMarkers } from './turnMerge';
import { mountedOwnershipTurns } from './turnOwnership';
import { renderedCheck, togglesVisibility } from './turnVisibility';

/** Site selectors and virtualized DOM identity; every visual surface belongs to the shared engine. */
export class CatalogTimelineAdapter implements TimelineAdapter {
  readonly route: { siteId: string; url: string };
  readonly mount: { anchor: () => HTMLElement; position: 'left' | 'right' };
  readonly storage;
  readonly turns: CatalogTimelineTurnSource;
  constructor(
    config: CatalogTimelineConfig,
    ownership: CatalogTurnOwnership,
    private readonly sendTimes: CatalogSendTimestamps | null = null,
  ) {
    this.route = { siteId: config.siteId, url: location.href.split('#')[0] };
    this.mount = { anchor: () => document.body, position: config.position };
    this.storage = createCatalogTimelineStoragePolicy(config, ownership, this.route.url);
    this.turns = new CatalogTimelineTurnSource(config, ownership, this.route.url);
  }
  viewport(element: HTMLElement): HTMLElement {
    return this.turns.viewport(element);
  }
  timestamps(): TimelineTimestampOwner | null {
    const owner = this.sendTimes?.ownerFor(this.route.url);
    if (!owner) return null;
    // A send time belongs to the prompt; a later reply shares its turn item and would repeat it.
    return {
      ...owner,
      update: (previous, next) =>
        owner.update(
          previous,
          next.filter((marker) => !this.turns.replyIds.has(marker.id)),
        ),
    };
  }
}

class CatalogTimelineTurnSource implements TimelineTurnSource {
  readonly navigation = 'virtualized';
  get homing(): TimelineHomingPolicy {
    return this.config.homing ?? { mode: 'bisect' };
  }
  get root(): HTMLElement | null {
    return document.body;
  }
  get anchor(): HTMLElement | null {
    return (
      Array.from(document.querySelectorAll<HTMLElement>(this.config.turnSelector)).find(
        renderedCheck(),
      ) ?? this.root
    );
  }
  count(): number {
    return document.querySelectorAll(this.config.turnSelector).length;
  }
  refresh(): boolean {
    return !!this.root;
  }
  async initialize(signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return false;
    this.startHistory();
    return this.refresh();
  }
  observe(callback: MutationCallback): MutationObserver {
    const observer = new MutationObserver((records, owner) => {
      if (this.shouldRefresh(records)) callback(records, owner);
    });
    // A history read that lands asks the engine for a fresh read like a DOM change does.
    this.notify = () => callback([], observer);
    if (this.root)
      observer.observe(this.root, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ['style', 'hidden'],
      });
    return observer;
  }
  private known: Marker[] = [];
  /** Markers that stand for a later reply rather than a prompt. */
  replyIds: ReadonlySet<string> = new Set();
  private readonly originalStamps = new Map<HTMLElement, string | null>();
  private history: HistoryLoader | null = null;
  private readonly historyMerge: HistoryMerge | null;
  private keyById: ReadonlyMap<string, string> = new Map();
  private notify: (() => void) | null = null;
  private readonly refreshSelector: string;

  constructor(
    private readonly config: CatalogTimelineConfig,
    private readonly ownership: CatalogTurnOwnership,
    private readonly url: string,
  ) {
    this.historyMerge = config.history?.keyAttributes.length
      ? new HistoryMerge(config.history.keyAttributes)
      : null;
    this.refreshSelector = [config.turnSelector, config.assistantTurnSelector, config.replySelector]
      .filter(Boolean)
      .join(', ');
  }

  /** Route lifetime: the read belongs to the conversation this source was made for. */
  private startHistory(): void {
    const history = this.config.history;
    if (this.history || !history || !this.historyMerge) return;
    const starId = starConversationId(this.config, this.url);
    const prefix = `${this.config.siteId}:conv:`;
    if (!starId?.startsWith(prefix)) return;
    this.history = startHistoryLoader(history, starId.slice(prefix.length), () => this.notify?.());
  }

  locate(markerId: string): HTMLElement | null {
    const known = this.known.find((marker) => marker.id === markerId);
    if (known?.element.isConnected) return known.element;
    const key = this.keyById.get(markerId);
    const attributes = this.config.history?.keyAttributes ?? [];
    if (!key) return null;
    const rendered = renderedCheck();
    for (const attribute of attributes) {
      for (const holder of Array.from(document.querySelectorAll(`[${attribute}]`))) {
        if (holder.getAttribute(attribute)?.trim() !== key) continue;
        const turn = holder.matches(this.config.turnSelector)
          ? holder
          : (holder.querySelector(this.config.turnSelector) ??
            holder.closest(this.config.turnSelector));
        if (turn instanceof HTMLElement && rendered(turn)) return turn;
        // This anchor supplies geometry for an attachment-only prompt.
        const attachment = this.config.history?.attachmentAnchor?.(holder);
        if (attachment && rendered(attachment)) return attachment;
      }
    }
    return null;
  }
  turnItem(element: HTMLElement): Element | null {
    const selector = this.config.turnItemSelector;
    return selector ? element.closest(selector) : null;
  }
  viewport(element: HTMLElement): HTMLElement {
    if (this.config.scrollContainerSelector) {
      try {
        const configured = document.querySelector<HTMLElement>(this.config.scrollContainerSelector);
        if (configured?.contains(element)) return configured;
      } catch {
        /* Fall back to the nearest scroll ancestor for stale catalog selectors. */
      }
    }
    for (
      let parent = element.parentElement;
      parent && parent !== document.body;
      parent = parent.parentElement
    ) {
      if (
        /(auto|scroll|overlay)/.test(getComputedStyle(parent).overflowY) &&
        parent.scrollHeight > parent.clientHeight
      )
        return parent;
    }
    return document.scrollingElement instanceof HTMLElement
      ? document.scrollingElement
      : document.documentElement;
  }

  read(previous: TimelineMarker[]): TimelineTurnSnapshot {
    const container = this.root;
    if (!container) return { markers: [], mountedCount: 0 };
    const selector = this.config.turnSelector;
    const replySelector = this.config.replySelector;
    const mounted: MountedTurn[] = replySelector
      ? mountedTurnsWithLaterReplies(container, selector, replySelector, renderedCheck())
      : Array.from(container.querySelectorAll<HTMLElement>(selector))
          .filter(renderedCheck())
          .map((element) => ({
            element,
            summary: turnSummary(element),
          }));
    for (const turn of mounted)
      if (!this.originalStamps.has(turn.element))
        this.originalStamps.set(turn.element, turn.element.getAttribute('data-gv-turn-id'));
    const viewport = this.viewport(mounted[0]?.element ?? container);
    const viewportTop =
      viewport === document.documentElement || viewport === document.body
        ? 0
        : viewport.getBoundingClientRect().top;
    const offset =
      viewport === document.documentElement || viewport === document.body
        ? window.scrollY
        : viewport.scrollTop;
    const reverse = getComputedStyle(viewport).flexDirection === 'column-reverse';
    const scrollTop = reverse
      ? Math.max(0, viewport.scrollHeight - viewport.clientHeight + offset)
      : offset;
    const old = new Map(previous.map((marker) => [marker.id, marker]));
    // Shared navigation remeasures returned markers; carry its frame back into the merge owner.
    for (const marker of this.known) {
      const measured = old.get(marker.id);
      if (measured?.center !== undefined) marker.center = measured.center;
      if (measured?.measuredAt !== undefined) marker.measuredAt = measured.measuredAt;
    }
    const centerOf = (element: HTMLElement): number => {
      const rect = element.getBoundingClientRect();
      return scrollTop + rect.top - viewportTop + rect.height / 2;
    };
    const history = this.history?.turns();
    if (history && this.historyMerge) {
      this.historyMerge.remember(previous);
      const composed = this.historyMerge.compose(history, mounted, centerOf);
      this.known = composed.markers;
      this.keyById = composed.keyById;
      if (composed.unknownKey) this.history?.reportUnknown();
    } else {
      this.known = mergeMountedTurns(rememberedMarkers(this.known, mounted), mounted, centerOf);
    }
    const pass =
      this.known.reduce((latest, marker) => Math.max(latest, marker.measuredAt ?? 0), 0) + 1;
    for (const marker of this.known) {
      if (!marker.element.isConnected) continue;
      marker.center = centerOf(marker.element);
      marker.measuredAt = pass;
    }
    this.ownership.observe(mountedOwnershipTurns(mounted));
    this.replyIds = new Set(this.known.filter((marker) => marker.reply).map(({ id }) => id));
    // A later reply's own text is its summary; the prompt's reply is still read up to the next prompt.
    const assistantByElement = this.assistantSummaries(
      mounted.filter((turn) => !turn.reply),
      container,
    );
    const historyAssistant = new Map(
      (history ?? []).map((turn) => [turn.key, turn.assistantSummary]),
    );
    const markers = this.known.map((marker, index) => ({
      id: marker.id,
      element: marker.element,
      summary: marker.summary,
      assistantSummary:
        assistantByElement.get(marker.element) ||
        old.get(marker.id)?.assistantSummary ||
        historyAssistant.get(this.keyById.get(marker.id) ?? '') ||
        '',
      baseN: this.known.length === 1 ? 0.5 : index / Math.max(1, this.known.length - 1),
      starred: false,
      hash: marker.hash,
      navigationKey: this.keyById.get(marker.id),
      center: marker.center,
      measuredAt: marker.measuredAt,
    }));
    return { markers, mountedCount: mounted.length };
  }

  private assistantSummaries(
    mounted: readonly MountedTurn[],
    container: HTMLElement,
  ): Map<HTMLElement, string> {
    const result = new Map<HTMLElement, string>();
    if (!this.config.assistantTurnSelector || mounted.length === 0) return result;
    const replies = Array.from(
      container.querySelectorAll<HTMLElement>(this.config.assistantTurnSelector),
    ).filter(renderedCheck());
    let replyIndex = 0;
    const isBefore = (first: Node, second: Node): boolean =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    for (let index = 0; index < mounted.length; index++) {
      const { element } = mounted[index];
      const next = mounted[index + 1]?.element;
      while (replyIndex < replies.length && !isBefore(element, replies[replyIndex])) {
        replyIndex++;
      }
      const reply = replies[replyIndex];
      if (!reply) break;
      if (next && !isBefore(reply, next)) continue;
      result.set(element, turnSummary(reply));
      replyIndex++;
    }
    return result;
  }

  shouldRefresh(records: MutationRecord[]): boolean {
    const selectors = this.refreshSelector;
    const elementOf = (node: Node): Element | null =>
      node instanceof Element ? node : node.parentElement;
    const touches = (node: Node): boolean => {
      const element = elementOf(node);
      return !!(element?.closest(selectors) || element?.querySelector(selectors));
    };
    const anyTouches = (nodes: NodeList): boolean => {
      for (let i = 0; i < nodes.length; i++) {
        if (touches(nodes[i])) return true;
      }
      return false;
    };
    return records.some((record) => {
      const targetEl = elementOf(record.target);
      if (
        targetEl?.closest(
          '[data-gv-turn-navigator], .timeline-preview-panel, .timeline-preview-toggle, .timeline-tooltip',
        )
      )
        return false;
      if (record.type === 'attributes') return togglesVisibility(record) && touches(record.target);
      return (
        !!targetEl?.closest(selectors) ||
        anyTouches(record.addedNodes) ||
        anyTouches(record.removedNodes)
      );
    });
  }

  stop(): void {
    for (const [element, original] of this.originalStamps) {
      if (original === null) element.removeAttribute('data-gv-turn-id');
      else element.setAttribute('data-gv-turn-id', original);
    }
    this.originalStamps.clear();
    this.known = [];
    this.replyIds = new Set();
    this.keyById = new Map();
    this.notify = null;
    void this.history?.stop();
    this.history = null;
  }
}

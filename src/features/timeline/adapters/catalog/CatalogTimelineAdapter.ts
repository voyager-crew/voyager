import {
  conversationVisibility,
  invalidateMounted,
  readMountedWindow,
  renderedRoot,
} from '@/core/conversation/mounted';
import { togglesVisibility } from '@/core/utils/renderedElements';
import { catalogText } from '@/features/conversation/catalog';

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
import { TurnBindings } from './turnBindings';
import { turnSummary } from './turnHash';
import { type Marker, mergeMountedTurns, rememberedMarkers } from './turnMerge';
import { mountedOwnershipTurns } from './turnOwnership';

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
    return renderedRoot(this.bindings.root, this.config.turnSelector) ?? this.root;
  }
  count(): number {
    return this.bindings.root.querySelectorAll(this.config.turnSelector).length;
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
    this.observer?.disconnect();
    this.previews = new WeakMap();
    const observer = new MutationObserver((records, owner) => {
      this.invalidatePreviews(records);
      if (this.shouldRefresh(records)) callback(records, owner);
    });
    this.observer = observer;
    // A history read that lands asks the engine for a fresh read like a DOM change does.
    this.notify = () => callback([], observer);
    if (this.root)
      observer.observe(this.root, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: [
          'style',
          'hidden',
          'aria-hidden',
          'class',
          ...(this.config.thinkingBlockSelector ? ['data-testid', 'role'] : []),
        ],
      });
    return observer;
  }
  invalidatePreviews(records: readonly MutationRecord[]): void {
    invalidateMounted(this.previews, records, this.refreshSelector);
  }
  private known: Marker[] = [];
  private previews = new WeakMap<HTMLElement, string>();
  private observer: MutationObserver | null = null;

  /** Markers that stand for a later reply rather than a prompt. */
  replyIds: ReadonlySet<string> = new Set();
  private readonly bindings: TurnBindings;
  private history: HistoryLoader | null = null;
  private readonly historyMerge: HistoryMerge | null;
  private notify: (() => void) | null = null;
  private readonly refreshSelector: string;

  constructor(
    private readonly config: CatalogTimelineConfig,
    private readonly ownership: CatalogTurnOwnership,
    private readonly url: string,
  ) {
    this.bindings = new TurnBindings(config);
    this.historyMerge = config.history?.keyAttributes.length
      ? new HistoryMerge(this.bindings)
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
    if (!known || location.href.split('#')[0] !== this.url) return null;
    return this.bindings.locate(known);
  }
  turnItem(element: HTMLElement): Element | null {
    const selector = this.config.turnItemSelector;
    return selector ? element.closest(selector) : null;
  }
  viewport(element: HTMLElement): HTMLElement {
    const configured = renderedRoot(document, this.config.scrollContainerSelector);
    if (configured?.contains(element)) return configured;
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
    const {
      turnSelector: user,
      assistantTurnSelector: assistant,
      turnItemSelector: exchange,
      replySelector,
      thinkingBlockSelector: thinking,
    } = this.config;
    if (this.observer) this.invalidatePreviews(this.observer.takeRecords());
    const root = this.bindings.root;
    const { messages, runs } = readMountedWindow(
      { root, user, assistant, exchange, rendered: conversationVisibility() },
      replySelector,
    );
    const assistantByElement = new Map<HTMLElement, string>();
    for (const message of messages) {
      if (message.role !== 'assistant' || !message.prompt || assistantByElement.has(message.prompt))
        continue;
      const { host } = message;
      // Only the live observer can invalidate cached summaries. Standalone reads stay fresh.
      let summary = this.observer ? this.previews.get(host) : undefined;
      if (summary === undefined) {
        summary = thinking ? catalogText(host, thinking, 600) : turnSummary(host);
        if (this.observer) this.previews.set(host, summary);
      }
      assistantByElement.set(message.prompt, summary);
    }
    const bubbleless = new Set<string>();
    const mounted = mountedTurnsWithLaterReplies(runs, !!replySelector, (reply) => {
      const prompt = this.bindings.bubblelessPrompt(reply);
      if (prompt) bubbleless.add(prompt.key);
      return prompt?.element ?? null;
    });
    this.bindings.bind(mounted);
    const viewport = root === container ? this.viewport(mounted[0]?.element ?? container) : root;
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
    const centerOf = (element: HTMLElement): number => {
      const rect = element.getBoundingClientRect();
      return scrollTop + rect.top - viewportTop + rect.height / 2;
    };
    const history = this.history?.turns();
    if (history && this.historyMerge) {
      const composed = this.historyMerge.compose(history, mounted, centerOf, previous);
      this.known = composed.markers;
      // Such a prompt is listed by the history alone, so one just sent needs a fresh read too.
      for (const turn of history) bubbleless.delete(turn.key);
      if (composed.unknownKey || bubbleless.size) this.history?.reportUnknown();
    } else {
      // Shared navigation remeasures returned markers; carry its frame back into the merge owner.
      for (const marker of this.known) {
        const measured = old.get(marker.id);
        if (measured?.center !== undefined) marker.center = measured.center;
        if (measured?.measuredAt !== undefined) marker.measuredAt = measured.measuredAt;
      }
      this.known = mergeMountedTurns(rememberedMarkers(this.known, mounted), mounted, centerOf);
    }
    const pass =
      this.known.reduce((latest, marker) => Math.max(latest, marker.measuredAt ?? 0), 0) + 1;
    for (const marker of this.known) {
      if (this.bindings.isMounted(marker.element)) marker.measuredAt = pass;
      else if (!history) marker.element = this.bindings.retire(marker.element);
    }
    this.ownership.observe(mountedOwnershipTurns(mounted));
    this.replyIds = new Set(this.known.filter((marker) => marker.reply).map(({ id }) => id));
    const markers = this.known.map((marker, index) => ({
      id: marker.id,
      element: marker.element,
      summary: marker.summary,
      assistantSummary:
        assistantByElement.get(marker.element) ||
        marker.assistantSummary ||
        (assistantByElement.has(marker.element)
          ? ''
          : (old.get(marker.id)?.assistantSummary ?? '')),
      baseN: this.known.length === 1 ? 0.5 : index / Math.max(1, this.known.length - 1),
      starred: false,
      hash: marker.hash,
      navigationKey: marker.navigationKey,
      center: marker.center,
      measuredAt: marker.measuredAt,
    }));
    return { markers, mountedCount: mounted.length };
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
      if (record.type === 'attributes') {
        if (
          record.attributeName === 'style' ||
          record.attributeName === 'hidden' ||
          record.attributeName === 'aria-hidden'
        ) {
          return togglesVisibility(record) && touches(record.target);
        }
        if (record.attributeName === 'class' && targetEl) {
          // A host can park an entire conversation under a utility class.
          const hidden = /(?:^|\s)(?:hidden|invisible)(?:\s|$)/;
          if (
            hidden.test(record.oldValue ?? '') !== hidden.test(targetEl.getAttribute('class') ?? '')
          )
            return touches(targetEl);
        }
        return !!this.config.thinkingBlockSelector && !!targetEl?.closest(selectors);
      }
      return (
        !!targetEl?.closest(selectors) ||
        anyTouches(record.addedNodes) ||
        anyTouches(record.removedNodes)
      );
    });
  }

  stop(): void {
    this.bindings.bind([]);
    this.observer?.disconnect();
    this.observer = null;
    this.historyMerge?.clear();
    this.known = [];
    this.replyIds = new Set();
    this.notify = null;
    void this.history?.stop();
    this.history = null;
  }
}

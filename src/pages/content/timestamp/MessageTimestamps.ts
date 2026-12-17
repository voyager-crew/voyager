import { whenHistoryTimestampsReady } from '@/core/gemini/historyReadiness';
import { isTimestampTurnId } from '@/core/gemini/timestampStore';
import { GEMINI_REACT_EXCHANGE_OWNER, GEMINI_REACT_USER_TURN_HOST } from '@/core/gemini/turnOwners';
import {
  buildConversationIdFromUrl,
  extractConversationIdFromUrl,
} from '@/core/utils/conversationIdentity';
import type { TimelineMarker } from '@/features/timeline/types';

import { getLegacyTurnIndex } from '../fork/turnId';
import type { TimestampService } from './TimestampService';
import {
  type HistoryTimestampStore,
  historyTimestampStore,
  subscribeHistoryTimestamps,
} from './historyTimestamps';
import { buildTimestampConversationId, timestampAccountSuffix } from './messageTimestampIdentity';
import { getLocalMessageTimestamp } from './messageTimestampLookup';

function isRowFlex(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  return style.display.includes('flex') && style.flexDirection.startsWith('row');
}

/**
 * The node a React prompt's label goes before: the section itself, or the wrapper that holds it
 * when the section sits in a row, so the label never shares a line with the bubble. It never
 * leaves the `article`, nor climbs into a wrapper that holds another prompt: one article can hold
 * the whole chat, and a label above that wrapper would sit above an earlier prompt.
 */
function aboveReactTurn(section: HTMLElement): HTMLElement {
  let anchor = section;
  for (let i = 0; i < 3; i++) {
    const parent = anchor.parentElement;
    if (
      !parent ||
      parent.matches(GEMINI_REACT_EXCHANGE_OWNER) ||
      !isRowFlex(parent) ||
      parent.querySelectorAll(GEMINI_REACT_USER_TURN_HOST).length > 1
    ) {
      break;
    }
    anchor = parent;
  }
  return anchor;
}

interface HistoryTimestampMatchKey {
  nativeConversationId: string;
  timestampConversationId: string;
  storeRevision: number;
  markerRevision: number;
}

interface MessageTimestampsContext {
  getMarkers(): readonly TimelineMarker[];
  getTurnText(element: HTMLElement): string;
  getTurnAliases(turnId: string): readonly string[];
  /** Whether a turn seen for the first time may take the current time; absent means yes. */
  mayRecordFirstSeen?(turnId: string): boolean;
}

interface MessageTimestampsOptions {
  previousUrl?: string | null;
  enabled?: boolean;
}

/** Owns one conversation's timestamp tracking, history subscription and message labels. */
export class MessageTimestamps {
  readonly url = window.location.href;
  readonly conversationId = buildConversationIdFromUrl(this.url);
  private readonly nativeConversationId = extractConversationIdFromUrl(this.url);
  private readonly accountSuffix = timestampAccountSuffix(this.url);
  private readonly timestampConversationId = buildTimestampConversationId(
    this.url,
    this.accountSuffix,
  );
  private historyTimestampStore: HistoryTimestampStore | null = null;
  private historyTimestampUnsubscribe: (() => void) | null = null;
  private historyTimestampMarkerRevision = 0;
  private lastHistoryTimestampMatch: HistoryTimestampMatchKey | null = null;
  private enabledValue = false;
  private destroyed = false;
  private readonly lifetime = new AbortController();
  private readonly initialTimestampSnapshotDelay = 800;
  private readonly draftTimestampAdoptionWindowMs = 5 * 60 * 1000;
  private timestampTrackingReady = false;
  private timestampStartupTimer: number | null = null;
  private readonly seenTurnIds = new Set<string>();
  private readonly unkeyedAtStartup = new WeakSet<HTMLElement>();
  private pendingDraftTimestampSourceConversationId: string | null;

  constructor(
    private readonly context: MessageTimestampsContext,
    private readonly timestampService: TimestampService,
    options: MessageTimestampsOptions = {},
  ) {
    this.enabledValue = options.enabled === true;
    const previousUrl = options.previousUrl;
    this.pendingDraftTimestampSourceConversationId =
      previousUrl &&
      !extractConversationIdFromUrl(previousUrl) &&
      this.nativeConversationId &&
      timestampAccountSuffix(previousUrl) === this.accountSuffix
        ? buildTimestampConversationId(previousUrl)
        : null;
  }

  async init(): Promise<void> {
    if (!this.isCurrent) return;
    this.historyTimestampStore = historyTimestampStore;
    // The page service owns the store's lifetime; this conversation only waits and subscribes.
    const ready = await whenHistoryTimestampsReady(this.lifetime.signal);
    if (!ready || !this.isCurrent) return;
    this.historyTimestampUnsubscribe = subscribeHistoryTimestamps((updatedCids) => {
      if (
        this.destroyed ||
        this.conversationId !== buildConversationIdFromUrl(window.location.href)
      )
        return;
      if (!this.nativeConversationId || !updatedCids.includes(`c_${this.nativeConversationId}`))
        return;
      if (this.applyHistoryTimestamps()) this.render();
    });
  }

  setEnabled(enabled: boolean): void {
    if (!this.isCurrent) return;
    this.enabledValue = enabled;
    this.lastHistoryTimestampMatch = null;
    if (enabled) this.applyHistoryTimestamps();
    this.render();
  }

  update(
    previousMarkers: readonly TimelineMarker[],
    nextMarkers: readonly TimelineMarker[],
    sentAt?: number,
  ): void {
    if (!this.isCurrent) return;
    if (nextMarkers.length === 0) {
      this.updateTimestampTracking([]);
      this.clearLabels();
      return;
    }
    if (this.didHistoryTimestampMarkerInputsChange(previousMarkers, nextMarkers)) {
      this.historyTimestampMarkerRevision++;
    }
    const markerIds = nextMarkers.map((marker) => marker.id);
    this.maybeAdoptDraftRouteTimestamps(markerIds);
    this.updateTimestampTracking(nextMarkers, sentAt);
    // History writes update TimestampService memory synchronously, so this pass renders them.
    this.applyHistoryTimestamps();
    this.render();
  }

  private getTimestampForMarker(marker: TimelineMarker): number | null {
    return getLocalMessageTimestamp(
      this.timestampService,
      this.timestampConversationId,
      this.context.getTurnAliases(marker.id),
      this.context.getTurnText(marker.element),
    );
  }

  private readonly labels = new Map<string, HTMLElement>();

  private clearLabels(): void {
    // Owned nodes include detached roots; a stale stop must not remove its successor's labels.
    for (const label of this.labels.values()) label.remove();
    this.labels.clear();
  }

  private render(): void {
    if (!this.isCurrent) return;
    const timestampService = this.timestampService;
    if (!this.enabledValue) {
      this.clearLabels();
      return;
    }

    const activeTurnIds = new Set<string>();
    const existingTimestampEls = new Map(this.labels);

    // Use markers instead of querying DOM - markers already have the correct elements
    const renderedTurnIds = new Set<string>();
    this.context.getMarkers().forEach((marker) => {
      activeTurnIds.add(marker.id);
      if (renderedTurnIds.has(marker.id)) {
        return;
      }
      renderedTurnIds.add(marker.id);

      const msgEl = marker.element;
      const parent = msgEl.parentElement;
      if (!msgEl.isConnected || !parent) {
        existingTimestampEls.get(marker.id)?.remove();
        this.labels.delete(marker.id);
        existingTimestampEls.delete(marker.id);
        return;
      }

      let insertionParent: HTMLElement | null = parent;
      let insertionAnchor: HTMLElement = msgEl;
      const alignClass = 'gv-timestamp-user';
      const existingTimestampEl = existingTimestampEls.get(marker.id) ?? null;
      try {
        if (msgEl.matches(GEMINI_REACT_USER_TURN_HOST)) {
          // React prompt (#1113): the label stacks just above its section, outside the prompt text.
          insertionAnchor = aboveReactTurn(msgEl);
          insertionParent = insertionAnchor.parentElement;
        } else {
          // Walk up to find the nearest horizontal row wrapper (avatar + bubble).
          // Then insert timestamp before that row so it is always above the whole message row.
          let rowWrapper: HTMLElement | null = null;
          let cursor: HTMLElement | null = parent;
          for (let i = 0; i < 4 && cursor; i++) {
            if (isRowFlex(cursor)) {
              rowWrapper = cursor;
              break;
            }
            cursor = cursor.parentElement;
          }
          if (rowWrapper && rowWrapper.parentElement) {
            insertionParent = rowWrapper.parentElement as HTMLElement;
            insertionAnchor = rowWrapper;
          }
        }
      } catch {}
      if (!insertionParent) {
        return;
      }

      const timestamp = this.getTimestampForMarker(marker);
      if (timestamp == null) {
        existingTimestampEls.get(marker.id)?.remove();
        this.labels.delete(marker.id);
        existingTimestampEls.delete(marker.id);
        return;
      }

      const formattedTime = timestampService.formatAbsoluteTime(timestamp);
      const desiredClassName = `gv-timestamp ${alignClass}`;
      const timestampEl = existingTimestampEl ?? document.createElement('div');
      timestampEl.setAttribute('data-gv-turn-id', marker.id);
      if (timestampEl.className !== desiredClassName) {
        timestampEl.className = desiredClassName;
      }
      if (timestampEl.textContent !== formattedTime) {
        timestampEl.textContent = formattedTime;
      }

      if (
        timestampEl.parentElement !== insertionParent ||
        timestampEl.nextSibling !== insertionAnchor
      ) {
        // Render timestamp above the message container (outside the bubble)
        insertionParent.insertBefore(timestampEl, insertionAnchor);
      }

      this.labels.set(marker.id, timestampEl);
      existingTimestampEls.delete(marker.id);
    });

    existingTimestampEls.forEach((el, turnId) => {
      if (!activeTurnIds.has(turnId)) {
        el.remove();
        this.labels.delete(turnId);
      }
    });
  }

  private updateTimestampTracking(markers: readonly TimelineMarker[], sentAt?: number): void {
    const submitted = sentAt === undefined ? undefined : markers.at(-1);
    if (!this.timestampTrackingReady) {
      for (const marker of markers) {
        this.seenTurnIds.add(marker.id);
        // A late reply id alone cannot turn an existing React prompt into a new send.
        if (
          getLegacyTurnIndex(marker.id) !== null &&
          marker.element.closest(GEMINI_REACT_EXCHANGE_OWNER)
        )
          this.unkeyedAtStartup.add(marker.element);
      }
      if (submitted) this.recordTimestampForTurn(submitted.id, sentAt);
      const shouldResetDelay = markers.length > 0 || this.seenTurnIds.size > 0;
      this.scheduleTimestampTrackingReady(shouldResetDelay);
      return;
    }

    for (const marker of markers) {
      if (this.seenTurnIds.has(marker.id)) continue;
      this.seenTurnIds.add(marker.id);
      if (marker !== submitted && this.unkeyedAtStartup.has(marker.element)) continue;
      this.recordTimestampForTurn(marker.id, marker === submitted ? sentAt : undefined);
    }
  }

  private scheduleTimestampTrackingReady(resetDelay: boolean): void {
    if (this.timestampTrackingReady) return;

    if (resetDelay && this.timestampStartupTimer !== null) {
      clearTimeout(this.timestampStartupTimer);
      this.timestampStartupTimer = null;
    }

    if (this.timestampStartupTimer !== null) return;

    this.timestampStartupTimer = window.setTimeout(() => {
      this.timestampTrackingReady = true;
      this.timestampStartupTimer = null;
    }, this.initialTimestampSnapshotDelay);
  }

  private recordTimestampForTurn(turnId: string, sentAt?: number): void {
    // Only record while the message-timestamps feature is enabled; existing
    // stored timestamps are kept untouched (backward compatibility).
    if (!this.isCurrent || !this.enabledValue) return;
    if (!isTimestampTurnId(turnId) || getLegacyTurnIndex(turnId) !== null) return;
    if (sentAt === undefined && this.context.mayRecordFirstSeen?.(turnId) === false) return;
    const timestampConversationId = this.timestampConversationId;
    if (!this.timestampService) return;
    if (this.timestampService.getTimestamp(timestampConversationId, turnId) !== null) return;

    const write =
      sentAt === undefined
        ? this.timestampService.recordTimestamp(timestampConversationId, turnId)
        : this.timestampService.recordTimestamp(
            timestampConversationId,
            turnId,
            sentAt,
            'first-seen',
          );
    write.catch(() => {});
  }

  private didHistoryTimestampMarkerInputsChange(
    previousMarkers: readonly TimelineMarker[],
    nextMarkers: readonly TimelineMarker[],
  ): boolean {
    if (previousMarkers.length !== nextMarkers.length) return true;

    for (let index = 0; index < nextMarkers.length; index++) {
      const previous = previousMarkers[index];
      const next = nextMarkers[index];
      if (previous.id !== next.id || previous.summary !== next.summary) return true;
    }

    return false;
  }

  /**
   * Overwrite first-seen timestamps with real server-side times captured from
   * Gemini's conversation-load RPC. Matching uses the same server turn id as
   * Timeline identity, so duplicate or edited prompt text is irrelevant.
   * Returns whether any stored timestamp changed.
   */
  private applyHistoryTimestamps(): boolean {
    const store = this.historyTimestampStore;
    const timestampService = this.timestampService;
    const markers = this.context.getMarkers();
    if (!store || !timestampService || markers.length === 0) return false;
    // Recording is opt-in via the feature toggle, same as recordTimestampForTurn.
    if (!this.isCurrent || !this.enabledValue) return false;

    const nativeConversationId = this.nativeConversationId;
    if (!nativeConversationId) return false;
    // Stale-manager guard: during an SPA conversation switch there is a window
    // where the URL already points at the next conversation while this instance
    // (and its markers) still belongs to the previous one.
    if (this.conversationId !== buildConversationIdFromUrl(window.location.href)) return false;
    const timestampConversationId = this.timestampConversationId;

    const storeRevision = store.getRevision(nativeConversationId);
    if (storeRevision === 0) return false;

    const matchKey: HistoryTimestampMatchKey = {
      nativeConversationId,
      timestampConversationId,
      storeRevision,
      markerRevision: this.historyTimestampMarkerRevision,
    };
    const previousMatch = this.lastHistoryTimestampMatch;
    if (
      previousMatch?.nativeConversationId === matchKey.nativeConversationId &&
      previousMatch.timestampConversationId === matchKey.timestampConversationId &&
      previousMatch.storeRevision === matchKey.storeRevision &&
      previousMatch.markerRevision === matchKey.markerRevision
    ) {
      return false;
    }

    const turns = store.getTurns(nativeConversationId);
    if (!turns) return false;

    const mountedTurnIds = new Set(markers.map((marker) => marker.id));
    this.lastHistoryTimestampMatch = matchKey;

    let changed = false;
    turns.forEach(({ turnId, timestampMs }) => {
      if (!isTimestampTurnId(turnId)) return;
      if (!mountedTurnIds.has(turnId)) return;
      if (timestampService.getTimestamp(timestampConversationId, turnId) === timestampMs) {
        return;
      }
      changed = true;
      timestampService
        .recordTimestamp(timestampConversationId, turnId, timestampMs)
        .catch(() => {});
    });
    return changed;
  }

  private maybeAdoptDraftRouteTimestamps(markerIds: string[]): void {
    if (
      !this.isCurrent ||
      !this.pendingDraftTimestampSourceConversationId ||
      markerIds.length === 0
    ) {
      return;
    }

    const sourceConversationId = this.pendingDraftTimestampSourceConversationId;
    const targetConversationId = this.timestampConversationId;

    const latestDraftTimestamp =
      this.timestampService.getLatestTimestampForConversation(sourceConversationId);

    this.pendingDraftTimestampSourceConversationId = null;

    if (
      latestDraftTimestamp == null ||
      Date.now() - latestDraftTimestamp > this.draftTimestampAdoptionWindowMs
    ) {
      return;
    }

    this.timestampService
      .adoptTimestamps(
        sourceConversationId,
        targetConversationId,
        markerIds.filter(isTimestampTurnId),
      )
      .catch(() => {});
  }

  /** For the site check (#1113): whether the startup window ended and how many labels show. */
  diagnose(): {
    readonly startupEnded: boolean;
    readonly shown: number;
    readonly writeFailed: boolean;
  } {
    let shown = 0;
    for (const label of this.labels.values()) if (label.isConnected) shown++;
    return {
      startupEnded: this.timestampTrackingReady,
      shown,
      writeFailed: this.timestampService.writeFailed(this.timestampConversationId),
    };
  }

  private get isCurrent(): boolean {
    // The route poller may lag navigation; the old owner must not touch the next chat or account DOM.
    return !this.destroyed && this.url.split('#')[0] === window.location.href.split('#')[0];
  }

  destroy(): void {
    if (this.destroyed) return;
    this.clearLabels();
    this.destroyed = true;
    this.lifetime.abort();
    if (this.timestampStartupTimer !== null) clearTimeout(this.timestampStartupTimer);
    this.timestampStartupTimer = null;
    this.historyTimestampUnsubscribe?.();
    this.historyTimestampUnsubscribe = null;
    this.historyTimestampStore = null;
  }
}

import { GEMINI_REACT_EXCHANGE_OWNER } from '@/core/gemini/turnOwners';
import { createReactTurnReader, REACT_TURN_ID_ATTRIBUTE } from '@/core/gemini/turnPairs';
import { extractConversationIdFromUrl } from '@/core/utils/conversationIdentity';
import type { TimelineMarker } from '@/features/timeline/types';

import { getLegacyTurnIndex, makeStableTurnId, readReactTurnKey } from '../fork/turnId';
import { GeminiTimelineTurnSource } from '../timeline/GeminiTimelineTurnSource';
import { MessageTimestamps } from './MessageTimestamps';
import type { TimestampService } from './TimestampService';
import { historyTimestampStore } from './historyTimestamps';
import type { ReactSendTime } from './reactSendTime';

const routeOf = (url: string): string => url.split('#')[0];
const SCAN_THROTTLE_MS = 200;

function isTimestampMutation(record: MutationRecord): boolean {
  const withinLabel = (node: Node): boolean =>
    (node instanceof Element ? node : node.parentElement)?.closest('.gv-timestamp') != null;
  if (withinLabel(record.target)) return true;
  if (record.type !== 'childList') return false;
  const changed = [...record.addedNodes, ...record.removedNodes];
  return changed.length > 0 && changed.every(withinLabel);
}

/** One route's DOM discovery; it never owns or rehydrates the page's durable timestamp cache. */
export class MessageTimestampCollector {
  private readonly url = location.href;
  private readonly lifetime = new AbortController();
  private readonly source = new GeminiTimelineTurnSource(false);
  /** The turn source's own markers, which its identity planning needs back unchanged. */
  private sourceMarkers: TimelineMarker[] = [];
  private markers: TimelineMarker[] = [];
  /** Ids `readReactTurnKey` gave turns that the source could only number. */
  private reactKeys = new Set<string>();
  private observer: MutationObserver | null = null;
  private scanTimer: number | null = null;
  private readonly timestamps: MessageTimestamps;

  constructor(
    service: TimestampService,
    previousUrl: string | null,
    private readonly sends: ReactSendTime,
  ) {
    const nativeCid = extractConversationIdFromUrl(this.url);
    this.timestamps = new MessageTimestamps(
      {
        getMarkers: () => this.markers,
        getTurnText: (element) => this.source.text.getTurnTextCached(element),
        getTurnAliases: (id) => {
          // A mounted window index never proves the corresponding full-history turn.
          if (getLegacyTurnIndex(id) !== null) return [];
          if (!nativeCid) return [id];
          const aliases = historyTimestampStore.getTurnIdAliases(nativeCid, id);
          return aliases.length > 0 ? aliases : [id];
        },
        // A React turn takes the current time only as the newest prompt: one that loads above it
        // was sent earlier, and history may have no matching id to correct it.
        mayRecordFirstSeen: (id) => !this.reactKeys.has(id) || this.markers.at(-1)?.id === id,
      },
      service,
      // The page service mounts a collector only while the setting is on.
      { enabled: true, previousUrl },
    );
  }

  async start(): Promise<void> {
    await this.timestamps.init();
    if (!this.isCurrent) return;
    await this.source.initialize(this.lifetime.signal);
    if (!this.isCurrent) return;
    // Observe the body too: an observer on Gemini's old main cannot see its replacement.
    this.observer = new MutationObserver((records) => {
      if (!this.isCurrent) {
        this.stop();
        return;
      }
      // Already scheduled to scan within SCAN_THROTTLE_MS: avoid refreshing root and
      // walking .closest('.gv-timestamp') on every streamed token.
      if (this.scanTimer !== null) return;
      const root = this.source.root;
      this.source.refresh();
      const relevant = records.filter((record) => !isTimestampMutation(record));
      // Own label insertions must not keep restarting the 800ms first-seen baseline.
      if (
        relevant.length > 0 &&
        (root !== this.source.root ||
          !root?.isConnected ||
          relevant.some((record) => root.contains(record.target)))
      )
        this.scheduleScan();
    });
    // A React reply can get its turn id after it mounts, with no text change to follow (#1113).
    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: [REACT_TURN_ID_ATTRIBUTE],
    });
    this.scan();
  }

  private get isCurrent(): boolean {
    return !this.lifetime.signal.aborted && routeOf(this.url) === routeOf(location.href);
  }

  /** Throttled, not debounced: a streaming answer mutates continuously and must not postpone scans forever. */
  private scheduleScan(): void {
    if (this.scanTimer !== null) return;
    this.scanTimer = window.setTimeout(() => {
      this.scanTimer = null;
      this.scan();
    }, SCAN_THROTTLE_MS);
  }

  private scan(): void {
    if (!this.isCurrent) return;
    this.source.refresh();
    const previous = this.markers;
    this.sourceMarkers = this.source.root?.isConnected
      ? this.source.read(this.sourceMarkers).markers
      : [];
    this.reactKeys = new Set();
    const readReplies = createReactTurnReader();
    this.markers = this.sourceMarkers.map((marker, index) =>
      this.keyForTimestamps(marker, index, readReplies),
    );
    const latest = this.markers.at(-1);
    const sentAt =
      latest && this.reactKeys.has(latest.id) ? this.sends.take(this.markers) : undefined;
    this.timestamps.update(previous, this.markers, sentAt);
  }

  /**
   * A positional marker cannot carry a time (its index may shift). A React-frontend prompt is
   * chosen by where it sits, not by its id: the turn source keeps any `data-turn-id` already on the
   * section (its own `u-N`, or a value Gemini might add), so it takes the key of its exchange
   * (#1113), and without one a positional id that is never recorded or labelled.
   */
  private keyForTimestamps(
    marker: TimelineMarker,
    index: number,
    readReplies: ReturnType<typeof createReactTurnReader>,
  ): TimelineMarker {
    if (!marker.element.closest(GEMINI_REACT_EXCHANGE_OWNER)) return marker;
    const key = readReactTurnKey(marker.element, readReplies);
    if (!key) return { ...marker, id: makeStableTurnId(index) };
    this.reactKeys.add(key);
    return { ...marker, id: key };
  }

  /** For the site check (#1113): the keys this route's markers got, and what the labels did. */
  diagnose(): {
    readonly observing: boolean;
    readonly markerIds: readonly string[];
    readonly startupEnded: boolean;
    readonly shown: number;
    readonly writeFailed: boolean;
  } {
    return {
      observing: this.observer !== null,
      markerIds: this.markers.map((marker) => marker.id),
      ...this.timestamps.diagnose(),
    };
  }

  stop(): void {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    this.observer?.disconnect();
    this.observer = null;
    if (this.scanTimer !== null) clearTimeout(this.scanTimer);
    this.scanTimer = null;
    this.source.stop();
    this.timestamps.destroy();
  }
}

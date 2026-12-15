import {
  GEMINI_ASSISTANT_TURN_HOSTS,
  GEMINI_USER_TURN_HOSTS,
  GEMINI_EXCHANGE_OWNER,
  GEMINI_REACT_EXCHANGE_OWNER,
  GEMINI_REACT_REPLY_HOST,
} from '@/core/gemini/turnOwners';
import { createReactTurnReader, REACT_TURN_ID_ATTRIBUTE } from '@/core/gemini/turnPairs';
import { extractConversationIdFromUrl } from '@/core/utils/conversationIdentity';
import type { TimelineMarker } from '@/features/timeline/types';

import { getLegacyTurnIndex, makeStableTurnId, readReactTurnKey } from '../fork/turnId';
import { GeminiTimelineTurnSource } from '../timeline/GeminiTimelineTurnSource';
import { addsSiblingMain, visibilityAttributes } from '../timeline/turnMutations';
import { MessageTimestamps } from './MessageTimestamps';
import type { TimestampService } from './TimestampService';
import { historyTimestampStore } from './historyTimestamps';
import type { ReactSendTime } from './reactSendTime';

const routeOf = (url: string): string => url.split('#')[0];
const SCAN_THROTTLE_MS = 200;

function affectsTimestamps(record: MutationRecord): boolean {
  const target = record.target instanceof Element ? record.target : record.target.parentElement;
  if (!target) return false;
  if (record.type === 'attributes') {
    return (
      record.attributeName === REACT_TURN_ID_ATTRIBUTE ||
      (record.attributeName === 'id' && target.matches(GEMINI_EXCHANGE_OWNER))
    );
  }
  const reply = target.closest(GEMINI_ASSISTANT_TURN_HOSTS);
  if (reply) {
    // Tokens don't change the prompt or its time. React can insert or replace
    // a whole subtree already carrying the id, without an attribute mutation.
    if (record.type !== 'childList' || !reply.matches(GEMINI_REACT_REPLY_HOST)) return false;
    for (const nodes of [record.addedNodes, record.removedNodes]) {
      for (const node of nodes) {
        if (
          node instanceof Element &&
          (node.hasAttribute(REACT_TURN_ID_ATTRIBUTE) ||
            (node.childElementCount && node.querySelector(`[${REACT_TURN_ID_ATTRIBUTE}]`)))
        )
          return true;
      }
    }
    return false;
  }
  // Own label insertions must not restart the 800ms first-seen baseline.
  if (target.closest('.gv-timestamp')) return false;
  if (record.type !== 'childList') return true;
  for (const nodes of [record.addedNodes, record.removedNodes]) {
    for (const node of nodes) {
      if (!(node instanceof Element && node.classList.contains('gv-timestamp'))) return true;
    }
  }
  return false;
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
  private needsBaseline = true;
  private readonly baseline = new WeakSet<Element>();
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
        // Earlier history and already mounted (possibly hidden) prompts are
        // not new sends. A confirmed submission can still supply its own time.
        mayRecordFirstSeen: (id) => {
          const latest = this.markers.at(-1);
          if (latest?.id !== id) return false;
          const host = latest.element.closest(GEMINI_USER_TURN_HOSTS);
          return !host || !this.baseline.has(host);
        },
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
      // Root discovery reads styles. Leave it to the throttled scan, after
      // checking the current root and the mutation shape without layout reads.
      if (this.scanTimer !== null) return;
      const root = this.source.root;
      if (
        !root?.isConnected ||
        root.hidden ||
        root.getAttribute('aria-hidden') === 'true' ||
        records.some(
          (record) =>
            this.source.changesPromptVisibility(record) ||
            (root.contains(record.target) && affectsTimestamps(record)) ||
            addsSiblingMain(record, root),
        )
      )
        this.scheduleScan();
    });
    // Both Angular exchanges and React replies can get their id after mounting.
    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: [REACT_TURN_ID_ATTRIBUTE, 'id', ...visibilityAttributes],
      attributeOldValue: true,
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
    const root = this.source.root;
    this.source.refresh();
    const previous = this.markers;
    this.sourceMarkers = this.source.root?.isConnected
      ? this.source.read(this.sourceMarkers).markers
      : [];
    // The replacement main may arrive empty. Only its first populated
    // snapshot can establish which prompts were already there.
    if (root !== this.source.root || !this.sourceMarkers.length) this.needsBaseline = true;
    if (this.needsBaseline && this.sourceMarkers.length) {
      this.needsBaseline = false;
      this.source.root
        ?.querySelectorAll(GEMINI_USER_TURN_HOSTS)
        .forEach((host) => this.baseline.add(host));
    }
    this.reactKeys = new Set();
    const readReplies = createReactTurnReader();
    this.markers = this.sourceMarkers.map((marker, index) =>
      this.keyForTimestamps(marker, index, readReplies),
    );
    const latest = this.markers.at(-1);
    const sentAt = latest?.element.closest(GEMINI_REACT_EXCHANGE_OWNER)
      ? this.sends.take(this.markers, this.reactKeys.has(latest.id))
      : undefined;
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
    this.sourceMarkers = [];
    this.markers = [];
    this.reactKeys.clear();
  }
}

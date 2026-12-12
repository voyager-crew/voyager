/**
 * Markers for every user turn of a conversation whose history was read
 * (`historyLoader`), joined with the turns mounted now (#1112).
 *
 * A turn's id is the same `c-<hash>` the DOM-only merge (`turnMerge`) gives
 * it, so stars and outline levels saved under mounted ids keep matching. The
 * hash is of the bubble's text once the turn has been seen mounted, and of the
 * original history text until then (the two are equal for a plain prompt). Repeats of
 * one text are numbered `~2`, `~3` in conversation order.
 *
 * A mounted turn joins its history entry by the key attribute it carries, or,
 * without a known key, by a text only one entry has. One the history lacks (a
 * prompt sent after the read, a later reply) is kept after the mounted turn
 * before it, so it stays listed after the host unmounts it; the caller asks
 * for a fresh read. Unmounted turns stand on a detached placeholder element,
 * which never passes a star or outline edit's page-evidence check.
 */
import { hashString } from '@/core/utils/hash';

import type { HistoryTurn } from './historyLoader';
import type { TurnBindings } from './turnBindings';
import { type Marker, type MountedTurn, stampTurn, TurnIds, mountedHash } from './turnMerge';

type SeenTurn = Pick<Marker, 'element' | 'hash' | 'summary' | 'center' | 'measuredAt' | 'reply'>;

type Anchor =
  | { readonly kind: 'after'; readonly key: string }
  | { readonly kind: 'before'; readonly key: string }
  | { readonly kind: 'end' };

interface ExtraTurn extends SeenTurn {
  anchor: Anchor;
}

interface HistoryComposition {
  readonly markers: Marker[];
  /** A mounted prompt carries a key the history lacks: a fresh read would list it. */
  readonly unknownKey: boolean;
}

/** Route-lifetime memory of what was seen mounted; one per turn source. */
export class HistoryMerge {
  private readonly seen = new Map<string, SeenTurn>();
  private readonly placeholders = new Map<string, HTMLElement>();
  private extras: ExtraTurn[] = [];

  constructor(private readonly bindings: TurnBindings) {}

  clear(): void {
    this.seen.clear();
    this.placeholders.clear();
    this.extras = [];
  }

  compose(
    history: readonly HistoryTurn[],
    mounted: readonly MountedTurn[],
    centerOf: (element: HTMLElement) => number,
    previous: readonly { element: HTMLElement; center?: number; measuredAt?: number }[],
  ): HistoryComposition {
    this.remember(previous);
    const keys = new Set(history.map((turn) => turn.key));
    const keyByText = new Map<string, string | null>();
    for (const turn of history) {
      const hash = hashString(turn.summary);
      keyByText.set(hash, keyByText.has(hash) ? null : turn.key);
    }
    let unknownKey = false;
    const joined = mounted.map((turn) => {
      if (turn.reply) return null;
      const key = this.bindings.keyOf(turn.element);
      if (key && keys.has(key)) return key;
      if (key) unknownKey = true;
      // Without a key the site still names, a text only one entry has joins it.
      return key ? null : (keyByText.get(mountedHash(turn)) ?? null);
    });

    // A virtualizer can recycle one element for a different history key.
    // Detached placeholders keep a usable navigation target without retaining the old DOM.
    const present = new Set(joined);
    for (const [key, turn] of this.seen) {
      if (!keys.has(key)) this.seen.delete(key);
      else if (!present.has(key)) turn.element = this.placeholder(key);
    }
    for (const key of this.placeholders.keys()) if (!keys.has(key)) this.placeholders.delete(key);
    // A hidden or repurposed DOM cell is no longer a prompt. Only a genuinely
    // detached cell can be a virtualized turn waiting to remount.
    this.extras = this.extras.filter((extra) => {
      if (extra.element.isConnected) return this.bindings.isMounted(extra.element);
      extra.element = this.bindings.retire(extra.element);
      return true;
    });

    mounted.forEach((turn, index) => {
      const key = joined[index];
      const center = centerOf(turn.element);
      if (key) {
        this.seen.set(key, {
          element: turn.element,
          hash: mountedHash(turn),
          summary: turn.summary,
          center,
        });
        this.extras = this.extras.filter((extra) => extra.element !== turn.element);
        return;
      }
      const anchor = this.anchorOf(joined, index);
      const hash = mountedHash(turn);
      const existing = this.extras.find(
        (extra) =>
          extra.reply === turn.reply &&
          (extra.element === turn.element ||
            (!extra.element.isConnected &&
              extra.hash === hash &&
              this.bindings.keyOf(extra.element) === this.bindings.keyOf(turn.element) &&
              sameAnchor(extra.anchor, anchor))),
      );
      const next = { ...turn, hash, center, anchor };
      if (existing) Object.assign(existing, next);
      else this.extras.push(next);
    });
    // Use the same evidence as the mounted join. A new prompt can repeat
    // an earlier one verbatim while its own key is still missing from history.
    this.extras = this.extras.filter((extra) => {
      if (extra.reply || extra.element.isConnected) return true;
      const key = this.bindings.keyOf(extra.element);
      return key ? !keys.has(key) : !keyByText.get(extra.hash);
    });

    const ids = new TurnIds();
    const markers: Marker[] = [];
    const push = (turn: SeenTurn, entry?: HistoryTurn): void => {
      const id = ids.claim(turn.hash);
      if (turn.element.isConnected) stampTurn(turn.element, id);
      markers.push({
        id,
        navigationKey: entry?.key,
        assistantSummary: entry?.assistantSummary,
        hash: turn.hash,
        summary: turn.summary,
        starred: false,
        element: turn.element,
        center: turn.center,
        ...(turn.measuredAt !== undefined ? { measuredAt: turn.measuredAt } : {}),
        dotElement: null,
        reply: turn.reply,
      });
    };
    const pushExtras = (matches: (anchor: Anchor) => boolean): void => {
      for (const extra of this.extras) if (matches(extra.anchor)) push(extra);
    };
    for (const turn of history) {
      pushExtras((anchor) => anchor.kind === 'before' && anchor.key === turn.key);
      push(this.seen.get(turn.key) ?? this.unseen(turn), turn);
      pushExtras((anchor) => anchor.kind === 'after' && anchor.key === turn.key);
    }
    pushExtras((anchor) => anchor.kind === 'end' || !keys.has(anchor.key));
    return { markers, unknownKey };
  }

  /** Carry the navigator's measured frame back, as the DOM-only merge does. */
  private remember(
    markers: readonly { element: HTMLElement; center?: number; measuredAt?: number }[],
  ): void {
    const byElement = new Map(markers.map((marker) => [marker.element, marker]));
    for (const turn of [...this.seen.values(), ...this.extras]) {
      const marker = byElement.get(turn.element);
      if (marker?.center === undefined) continue;
      turn.center = marker.center;
      if (marker.measuredAt !== undefined) turn.measuredAt = marker.measuredAt;
    }
  }

  private placeholder(key: string): HTMLElement {
    let element = this.placeholders.get(key);
    if (!element) {
      element = document.createElement('div');
      this.placeholders.set(key, element);
    }
    return element;
  }

  private unseen(turn: HistoryTurn): SeenTurn {
    return {
      element: this.placeholder(turn.key),
      hash: turn.sourceHash ?? hashString(turn.summary),
      summary: turn.summary,
      center: 0,
    };
  }

  private anchorOf(joined: readonly (string | null)[], index: number): Anchor {
    for (let i = index - 1; i >= 0; i--) {
      const key = joined[i];
      if (key) return { kind: 'after', key };
    }
    for (let i = index + 1; i < joined.length; i++) {
      const key = joined[i];
      if (key) return { kind: 'before', key };
    }
    return { kind: 'end' };
  }
}

function sameAnchor(a: Anchor, b: Anchor): boolean {
  return a.kind === b.kind && (a.kind === 'end' || (b.kind !== 'end' && a.key === b.key));
}

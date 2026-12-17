import type { TimelineTurnSource } from './TimelineAdapter';
import { areSelfInjectedMutations } from './timelineSearchHighlight';
import type { TimelineMarker } from './types';

/** A structural change supersedes a queued preview update. Both share one timer. */
export class TimelineRefreshScheduler {
  private recalcTimer: number | null = null;
  private destroyed = false;

  constructor(
    private readonly turns: TimelineTurnSource,
    private readonly lastMarker: () => TimelineMarker | undefined,
    private readonly recalculate: () => void,
    private readonly refreshTooltip: () => void,
  ) {}

  observe(): MutationObserver {
    return this.turns.observe(this.onTurnsChanged, this.onLastReply);
  }

  private readonly onTurnsChanged: MutationCallback = (records) => {
    if (!areSelfInjectedMutations(records)) this.schedule();
  };

  private readonly onLastReply = (): void => {
    // A pending full read already includes this change. Don't postpone it
    // indefinitely while tokens are streaming.
    if (this.destroyed || this.recalcTimer !== null) return;
    this.recalcTimer = window.setTimeout(() => {
      this.recalcTimer = null;
      const marker = this.lastMarker();
      const text = this.turns.lastReplyText?.();
      if (!marker || text === undefined) return this.recalculate();
      if (marker.assistantSummary === text) return;
      marker.assistantSummary = text;
      this.refreshTooltip();
    }, 200);
  };
  schedule(): void {
    if (this.destroyed) return;
    if (this.recalcTimer !== null) clearTimeout(this.recalcTimer);
    this.recalcTimer = window.setTimeout(() => {
      this.recalcTimer = null;
      this.recalculate();
    }, 200);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.recalcTimer !== null) clearTimeout(this.recalcTimer);
    this.recalcTimer = null;
  }
}

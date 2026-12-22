import { GEMINI_REACT_REPLY_HOST } from '@/core/gemini/turnOwners';
import { createReactTurnReader, findReactPrompt } from '@/core/gemini/turnPairs';
import {
  type HighlightColor,
  type HighlightPresetColor,
  type HighlightRecordV1,
  getHighlightColorHex,
  isHighlightPresetColor,
} from '@/core/types/highlight';
import {
  type TimelineAnnotation,
  timelineAnnotations,
} from '@/features/timeline/timelineAnnotations';

import { readServerTurnId } from '../fork/turnId';
import { createHighlightVisibilityRead } from './dom';
import { translate } from './messages';

const SOURCE = 'highlight';
/** The Angular element around one whole turn. */
const TURN_CONTAINER_SELECTOR = '.conversation-container';
/** Deeper than the text tints: a tick a few pixels wide needs the extra contrast. */
const TICK_COLORS: Record<HighlightPresetColor, string> = {
  yellow: '#e8b400',
  green: '#24a148',
  blue: '#1a73e8',
  pink: '#d9468f',
};

function tickColor(color: HighlightColor): string {
  return isHighlightPresetColor(color) ? TICK_COLORS[color] : getHighlightColorHex(color);
}

/** A mark's turn: its timeline marker id and the elements that start and end it on the page. */
function readMarkedTurn(mark: HTMLElement, readReplies: ReturnType<typeof createReactTurnReader>) {
  const container = mark.closest<HTMLElement>(TURN_CONTAINER_SELECTOR);
  // React has no element around one turn: it runs from the prompt to the end of the reply.
  const end = container ?? mark.closest<HTMLElement>(GEMINI_REACT_REPLY_HOST);
  const start = container ?? (end && findReactPrompt(end, readReplies));
  const turnId = readServerTurnId(start, readReplies);
  return start && end && turnId ? { turnId, start, end } : null;
}

/** How far down its turn the mark starts, 0 = turn top, 1 = turn bottom. */
function progressInTurn(mark: HTMLElement, start: HTMLElement, end: HTMLElement): number {
  const { top } = start.getBoundingClientRect();
  const last = end.getBoundingClientRect();
  const progress = (mark.getBoundingClientRect().top - top) / (last.top + last.height - top);
  return Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
}

/** Publishes each visible highlight to the timeline, which places and draws its tick. */
export class HighlightTimelineAnnotations {
  private enabled = true;
  private destroyed = false;

  constructor(
    private readonly records: ReadonlyMap<string, HighlightRecordV1>,
    private readonly marks: ReadonlyMap<string, readonly HTMLElement[]>,
    private readonly onActivate: (id: string) => void,
  ) {}

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.render();
  }

  render(): void {
    const annotations: TimelineAnnotation[] = [];
    if (this.enabled && !this.destroyed) {
      const isVisibleHighlightMark = createHighlightVisibilityRead();
      const readReplies = createReactTurnReader();
      for (const [id, record] of this.records) {
        const mark = this.marks.get(id)?.find(isVisibleHighlightMark);
        const turn = mark && readMarkedTurn(mark, readReplies);
        if (!mark || !turn) continue;
        annotations.push({
          id,
          turnId: turn.turnId,
          progress: progressInTurn(mark, turn.start, turn.end),
          color: tickColor(record.color),
          label: translate('highlightTimelineAriaLabel', 'Open saved highlight'),
          title: record.anchor.quote.exact.replace(/\s+/g, ' ').trim().slice(0, 160),
        });
      }
    }
    timelineAnnotations.publish(SOURCE, annotations, this.onActivate);
  }

  clear(): void {
    timelineAnnotations.publish(SOURCE, [], this.onActivate);
  }

  destroy(): void {
    this.destroyed = true;
    this.clear();
  }
}

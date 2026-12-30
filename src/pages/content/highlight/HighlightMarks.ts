import {
  HIGHLIGHT_COLORS,
  type HighlightColor,
  type HighlightRecordV1,
  getHighlightColorHex,
  isHighlightPresetColor,
} from '@/core/types/highlight';

import { resolveHighlightAnchorInRoots } from './anchor';
import { geminiHighlightTurns } from './geminiPage';
import { translateWith } from './messages';
import type { HighlightTurnDom, HighlightTurns } from './page';

function unwrapMark(mark: HTMLElement): void {
  const parent = mark.parentNode;
  if (!parent) return;
  mark.replaceWith(...Array.from(mark.childNodes));
  parent.normalize();
}

/** Unwrap in reverse so split text nodes merge back in document order. */
function unwrapAll(marks: readonly HTMLElement[]): void {
  [...marks].reverse().forEach(unwrapMark);
}

function highlightColorBackground(color: HighlightColor, alpha = 0.3): string {
  const hex = getHighlightColorHex(color);
  const red = Number.parseInt(hex.slice(1, 3), 16);
  const green = Number.parseInt(hex.slice(3, 5), 16);
  const blue = Number.parseInt(hex.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

/**
 * On every mark of a highlight whose note has text. A stable, documented hook: custom plugins
 * style it (see `siteFacts.ts`), so renaming it breaks their CSS.
 */
export const HIGHLIGHT_ANNOTATED_CLASS = 'gv-highlight-mark--annotated';
/** The highlight's solid colour on each mark, which the annotated underline derives from. */
const HIGHLIGHT_COLOR_PROPERTY = '--gv-highlight-color';
const NOTE_PREVIEW_MAX_CHARS = 280;

type MarkState = Pick<HighlightRecordV1, 'color' | 'note'>;

/**
 * Writes only what differs. Renders repeat while a reply streams, and even a same-value write is a
 * mutation: it makes the timeline drop its cached previews and the page recompute styles.
 */
function applyMarkColor(element: HTMLElement, color: HighlightColor): void {
  const preset = isHighlightPresetColor(color);
  HIGHLIGHT_COLORS.forEach((candidate) => {
    const name = `gv-highlight-mark-${candidate}`;
    const wanted = candidate === color;
    if (element.classList.contains(name) !== wanted) element.classList.toggle(name, wanted);
  });
  const background = preset ? '' : highlightColorBackground(color);
  if (element.style.backgroundColor !== background) element.style.backgroundColor = background;
  const solid = getHighlightColorHex(color);
  if (element.style.getPropertyValue(HIGHLIGHT_COLOR_PROPERTY) !== solid) {
    element.style.setProperty(HIGHLIGHT_COLOR_PROPERTY, solid);
  }
}

function notePreview(note: string): string {
  const chars = Array.from(note);
  return chars.length > NOTE_PREVIEW_MAX_CHARS
    ? `${chars.slice(0, NOTE_PREVIEW_MAX_CHARS).join('')}…`
    : note;
}

/** Colour plus the note cue: the annotated class and a hover preview that is also the description. */
function applyMarkState(element: HTMLElement, state: MarkState): void {
  applyMarkColor(element, state.color);
  const note = state.note?.trim() ?? '';
  element.classList.toggle(HIGHLIGHT_ANNOTATED_CLASS, note.length > 0);
  const title = notePreview(note);
  if (!title) element.removeAttribute('title');
  else if (element.title !== title) element.title = title;
}

function getRangeTextNodes(range: Range): Text[] {
  const root = range.commonAncestorContainer;
  if (root instanceof Text) return [root];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    if (current instanceof Text) {
      try {
        if (range.intersectsNode(current)) nodes.push(current);
      } catch {}
    }
    current = walker.nextNode();
  }
  return nodes;
}

function wrapHighlightRange(
  range: Range,
  id: string,
  state: MarkState,
  ariaLabel: string,
): HTMLElement[] {
  const textNodes = getRangeTextNodes(range);
  const marks: HTMLElement[] = [];
  // Read the boundaries once: wrapping moves nodes, and a live range follows them.
  const { startContainer, startOffset, endContainer, endOffset } = range;

  for (const node of [...textNodes].reverse()) {
    const start = node === startContainer ? startOffset : 0;
    const end = node === endContainer ? endOffset : node.data.length;
    if (end <= start) continue;

    let selected = node;
    if (end < selected.data.length) selected.splitText(end);
    if (start > 0) selected = selected.splitText(start);

    const mark = document.createElement('mark');
    mark.className = 'gv-highlight-mark';
    applyMarkState(mark, state);
    mark.dataset.gvHighlightId = id;
    mark.setAttribute('role', 'button');
    mark.setAttribute('aria-label', ariaLabel);
    mark.tabIndex = -1;
    selected.replaceWith(mark);
    mark.appendChild(selected);
    marks.unshift(mark);
  }

  if (marks[0]) marks[0].tabIndex = 0;
  return marks;
}

function setRecordState(elements: readonly HTMLElement[], state: MarkState): void {
  elements.forEach((element) => applyMarkState(element, state));
}

/** Owns reversible text marks; records and observer suppression stay with the manager. */
export class HighlightMarks {
  private readonly marks = new Map<string, HTMLElement[]>();

  constructor(private readonly page: HighlightTurns = geminiHighlightTurns) {}

  get elements(): ReadonlyMap<string, readonly HTMLElement[]> {
    return this.marks;
  }

  render(records: ReadonlyMap<string, HighlightRecordV1>): void {
    let turns: Map<string, HighlightTurnDom> | undefined;
    let mountedIds: ReadonlySet<string> | undefined;
    for (const [id, record] of records) {
      const tracked = this.marks.get(id) ?? [];
      // Unwrap marks the host detached before forgetting them: the turn may come back later,
      // and nothing would remove its marks then.
      unwrapAll(tracked.filter((mark) => !mark.isConnected));
      const existing = tracked.filter((mark) => mark.isConnected);
      const existingText = existing.map((mark) => mark.textContent ?? '').join('');
      if (existing.length > 0 && existingText === record.anchor.quote.exact) {
        this.marks.set(id, existing);
        setRecordState(existing, record);
        continue;
      }

      existing.reverse().forEach(unwrapMark);

      this.marks.delete(id);
      const normalizedTurnId = this.page.resolveStoredId(record.turnId);
      if (!normalizedTurnId) continue;
      mountedIds ??= this.page.mountedIds?.();
      if (mountedIds && !mountedIds.has(normalizedTurnId)) continue;
      // Streaming elsewhere need not rediscover turns when all marks survived.
      // Rebuild from the current, verified transcript on the first missing mark.
      if (!turns) {
        turns = new Map();
        for (const candidate of this.page.collect()) {
          const resolved = this.page.resolveMountedId(candidate.turnId);
          if (resolved) turns.set(resolved, candidate);
        }
      }
      const turn = turns.get(normalizedTurnId);
      if (!turn || turn.streaming) continue;
      const range = resolveHighlightAnchorInRoots(turn.assistantRoots, record.anchor);
      if (!range) continue;
      const label = translateWith('highlightAriaLabel', 'Highlight: {text}', {
        text: record.anchor.quote.exact.slice(0, 120),
      });
      const rendered = wrapHighlightRange(range, id, record, label);
      if (rendered.length > 0) this.marks.set(id, rendered);
    }

    for (const [id, elements] of this.marks) {
      if (records.has(id)) continue;
      elements.forEach(unwrapMark);
      this.marks.delete(id);
    }
  }

  /** Restyle every mark of a saved highlight: its colour and whether it carries a note. */
  update(record: HighlightRecordV1): void {
    setRecordState(this.marks.get(record.id) ?? [], record);
  }

  remove(id: string): void {
    (this.marks.get(id) ?? []).reverse().forEach(unwrapMark);
    this.marks.delete(id);
  }

  clear(): void {
    unwrapAll(Array.from(this.marks.values()).flat());
    this.marks.clear();
  }
}

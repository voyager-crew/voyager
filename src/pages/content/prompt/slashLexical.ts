/**
 * The `/` query in a Lexical composer (Gemini's React page, Kimi). Lexical
 * reverts DOM edits it did not make, renders its own in a microtask, and
 * reports neither them nor an undo with an `input` event.
 */
import {
  deleteLexicalSelection,
  insertLexicalText,
  isLexicalComposer,
} from '@/core/services/composer/lexical';

import { promptPageScope } from './promptPageScope';
import {
  type PromptQuery,
  createQueryRange,
  findTextBoundary,
  getPromptQuery,
  parsePromptQuery,
} from './slashComposerText';

/** The caret's range when it is in `input`; the reader may be filling a template instead. */
function caretIn(input: HTMLElement): Range | null {
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  return range && input.contains(range.commonAncestorContainer) ? range : null;
}

/**
 * The `/query` at the caret. Lexical draws a line break as `<br>`, which a
 * range's text leaves out, so there only the caret's own line is read.
 */
export function readPromptQuery(input: HTMLElement): PromptQuery | null {
  const caret = isLexicalComposer(input) ? caretIn(input) : null;
  if (!caret) return getPromptQuery(input);
  const prefix = document.createRange();
  prefix.selectNodeContents(input);
  prefix.setEnd(caret.endContainer, caret.endOffset);
  const contents = prefix.cloneContents();
  const paragraph = contents.lastElementChild ?? contents;
  const line = document.createRange();
  line.selectNodeContents(paragraph);
  const lineBreak = Array.from(paragraph.querySelectorAll('br')).at(-1);
  if (lineBreak) line.setStartAfter(lineBreak);
  const text = line.toString();
  return parsePromptQuery(input, text, prefix.toString().length - text.length, caret.cloneRange());
}

/** Whether the caret's query is no longer `query`, as after an undo, a paste or a caret move. */
export function isQueryStale(query: PromptQuery): boolean {
  if (!isLexicalComposer(query.input) || !caretIn(query.input)) return false;
  const current = readPromptQuery(query.input);
  return (
    current?.query !== query.query || current.start !== query.start || current.end !== query.end
  );
}

/** Calls `onChange` when a Lexical composer's text or caret changes, which fires no `input`. */
export function watchSilentEdits(input: HTMLElement, onChange: () => void): () => void {
  if (!isLexicalComposer(input)) return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(input, { childList: true, characterData: true, subtree: true });
  document.addEventListener('selectionchange', onChange);
  return () => {
    observer.disconnect();
    document.removeEventListener('selectionchange', onChange);
  };
}

/** The query's range without the line break before it, which a text offset cannot tell apart. */
function queryRangeInLine(query: PromptQuery): Range | null {
  const range = createQueryRange(query);
  const slash = findTextBoundary(query.input, query.start + 1);
  if (range && slash) range.setStart(slash.node, slash.offset - 1);
  return range;
}

const announced = new WeakSet<Event>();

/** Lexical cancels the `input` of an edit it makes itself, and draft saving waits for one. */
function announceEdit(input: HTMLElement): void {
  const event = new Event('input', { bubbles: true });
  announced.add(event);
  input.dispatchEvent(event);
}

/** Whether `event` only announces the menu's own edit, which must not open the menu again. */
export function announcesOwnEdit(event: Event): boolean {
  return announced.has(event);
}

/**
 * Swaps the typed `/query` for `text` through the editor itself. Null when the
 * composer is not Lexical; false, with the text left as it was, when the query
 * is no longer there or the editor refused.
 */
export function replaceQueryInLexical(query: PromptQuery, text: string): boolean | null {
  if (!isLexicalComposer(query.input)) return null;
  const range = queryRangeInLine(query);
  const selection = window.getSelection();
  if (!range || !selection || range.cloneContents().querySelector('br')) return false;
  if (range.toString() !== `/${query.query}`) return false;
  query.input.focus();
  selection.removeAllRanges();
  selection.addRange(range);
  const replaced = text
    ? insertLexicalText(query.input, text)
    : deleteLexicalSelection(query.input);
  if (replaced) queueMicrotask(() => announceEdit(query.input));
  return replaced;
}

/**
 * Runs `next` once an edit just made to `input` is on the page. In Lexical it
 * is dropped if the page or account has changed by then.
 */
export function afterQueryRendered(input: HTMLElement, next: () => void): void {
  if (!isLexicalComposer(input)) {
    next();
    return;
  }
  const scope = promptPageScope();
  queueMicrotask(() => {
    if (input.isConnected && promptPageScope() === scope) next();
  });
}

/** Lexical takes the first character of an empty composer itself, so a lone `/` fires no `input`. */
export function afterSilentSlash(event: InputEvent, input: HTMLElement, next: () => void): void {
  if (event.data !== '/' || !isLexicalComposer(input)) return;
  setTimeout(() => {
    if (event.defaultPrevented && input.isConnected) next();
  });
}

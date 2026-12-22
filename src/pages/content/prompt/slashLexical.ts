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

import { type PromptQuery, createQueryRange, findTextBoundary } from './slashComposerText';

/** Whether the composer no longer holds `query` where it was read, as after an undo. */
export function isQueryStale(query: PromptQuery): boolean {
  if (!isLexicalComposer(query.input)) return false;
  return createQueryRange(query)?.toString() !== `/${query.query}`;
}

/** The query's range without the line break before it, which a text offset cannot tell apart. */
function queryRangeInLine(query: PromptQuery): Range | null {
  const range = createQueryRange(query);
  const slash = findTextBoundary(query.input, query.start + 1);
  if (range && slash) range.setStart(slash.node, slash.offset - 1);
  return range;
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
  if (!range || !selection || isQueryStale(query)) return false;
  query.input.focus();
  selection.removeAllRanges();
  selection.addRange(range);
  return text ? insertLexicalText(query.input, text) : deleteLexicalSelection(query.input);
}

/**
 * Runs `next` once an edit just made to `input` is on the page. In Lexical it
 * is dropped if the reader has left the page by then.
 */
export function afterQueryRendered(input: HTMLElement, next: () => void): void {
  if (!isLexicalComposer(input)) {
    next();
    return;
  }
  const { href } = window.location;
  queueMicrotask(() => {
    if (input.isConnected && window.location.href === href) next();
  });
}

/** Lexical takes the first character of an empty composer itself, so a lone `/` fires no `input`. */
export function afterSilentSlash(event: InputEvent, input: HTMLElement, next: () => void): void {
  if (event.data !== '/' || !isLexicalComposer(input)) return;
  setTimeout(() => {
    if (event.defaultPrevented && input.isConnected) next();
  });
}

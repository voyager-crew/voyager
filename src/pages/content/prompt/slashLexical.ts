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
} from './slashComposerText';

/** The query at the caret now, which an undo or a paste may have changed without a word. */
export function currentQuery(query: PromptQuery): PromptQuery | null {
  return isLexicalComposer(query.input) ? getPromptQuery(query.input) : query;
}

export function isQueryStale(query: PromptQuery): boolean {
  const current = currentQuery(query);
  return current?.start !== query.start || current.end !== query.end;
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
  if (!range || !selection || range.toString() !== `/${query.query}`) return false;
  query.input.focus();
  selection.removeAllRanges();
  selection.addRange(range);
  return text ? insertLexicalText(query.input, text) : deleteLexicalSelection(query.input);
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

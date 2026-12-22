import { insertIntoComposer } from '@/core/services/composer';
import { isLexicalComposer } from '@/core/services/composer/lexical';
import { replaceQuillText } from '@/core/services/composer/quill';
import { setTextFieldValue } from '@/core/services/composer/textField';

/** Gemini draft/folder replacement keeps its single-command Quill compatibility path. */
export function setInputText(input: HTMLElement, text: string): void {
  if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
    // Draft restore historically writes without stealing focus or resetting an unchanged caret.
    setTextFieldValue(input, text);
  } else {
    replaceQuillText(input, text);
  }
}

/**
 * Puts a whole draft or forked chat into `input`, line breaks included: Gemini's React composer
 * (Lexical) drops them from the single command `setInputText` sends. Lexical renders the text a
 * microtask later, so a caller that reads the composer back at once must not use this. Any other
 * Lexical editor on the page, such as one in a dialog, keeps the old write. False when the
 * composer refused the text.
 */
export function restoreInputText(input: HTMLElement, text: string): boolean {
  if (isLexicalComposer(input) && input.closest('[data-chat-composer-dock]')) {
    return insertIntoComposer(input, text, 'replace');
  }
  setInputText(input, text);
  return true;
}

import { USER_LATEX_ORIGINAL_ATTRIBUTE, textWithLatexSource } from '@/core/utils/userLatexSource';

import { GEMINI_REACT_REPLY_HOST, GEMINI_REACT_USER_TURN_HOST } from '../turnOwners';

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Whether Gemini's React page drew `element`: it wraps each prompt and reply in a section. */
export function isReactMessage(element: Element): boolean {
  return element.closest(`${GEMINI_REACT_USER_TURN_HOST}, ${GEMINI_REACT_REPLY_HOST}`) !== null;
}

/** Puts formulas Voyager rendered in a detached prompt back to what the reader typed. */
export function restoreTypedLatex(root: Element): void {
  for (const line of root.querySelectorAll(`[${USER_LATEX_ORIGINAL_ATTRIBUTE}]`)) {
    const typed = textWithLatexSource(line);
    if (typed !== line.textContent) line.textContent = typed;
  }
}

/** A detached copy has no layout, so its text would run one paragraph into the next. */
export function separateLines(root: Element): void {
  root.querySelectorAll('br').forEach((element) => element.replaceWith('\n'));
  root
    .querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, pre')
    .forEach((element) => element.after('\n'));
}

/**
 * Whether a sent prompt on the React page says `text`, line breaks and spaces counted alike. The
 * page's and Voyager's own controls inside the prompt are left out. False on the old page.
 */
export function reactPromptSays(turn: Element, text: string): boolean {
  const section = turn.closest(GEMINI_REACT_USER_TURN_HOST);
  if (!section) return false;
  const clone = section.cloneNode(true) as Element;
  restoreTypedLatex(clone);
  clone
    .querySelectorAll('button, .gv-fork-indicator-group, .gv-timestamp')
    .forEach((element) => element.remove());
  separateLines(clone);
  return normalize(clone.textContent ?? '') === normalize(text);
}

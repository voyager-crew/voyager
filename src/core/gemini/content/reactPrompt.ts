const squash = (text: string): string => text.replace(/\s+/g, '');

/**
 * Whether a sent prompt on Gemini's React page says `text`. The page draws each line as its own
 * paragraph with nothing between them, so the two are compared without white space, and without
 * the page's and Voyager's own controls inside the prompt. False for the old page's prompts.
 */
export function reactPromptSays(turn: Element, text: string): boolean {
  const section = turn.closest('section');
  if (!section) return false;
  const clone = section.cloneNode(true) as Element;
  clone
    .querySelectorAll('button, .gv-fork-indicator-group, .gv-timestamp')
    .forEach((element) => element.remove());
  return squash(clone.textContent ?? '') === squash(text);
}

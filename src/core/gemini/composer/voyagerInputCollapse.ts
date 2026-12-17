/**
 * The page state Voyager's Gemini input collapse (`pages/content/inputCollapse`)
 * leaves on the composer, for code below `pages` that must see through it.
 */

/** On the composer container while it is collapsed; its children are hidden. */
export const GEMINI_INPUT_COLLAPSED_CLASS = 'gv-input-collapsed';

/**
 * The composer container input collapse has collapsed, or `null`. Collapsed, it
 * hides the editor and the model picker; a click on it runs the feature's own
 * expand handler.
 */
export function findCollapsedGeminiComposer(doc: Document = document): HTMLElement | null {
  return doc.querySelector<HTMLElement>(`.${GEMINI_INPUT_COLLAPSED_CLASS}`);
}

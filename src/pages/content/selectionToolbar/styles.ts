import { DARK_READER_SKIP_CLASS } from '@/core/ui/darkReader';

import selectionToolbarStyles from './selectionToolbar.css?inline';

const STYLE_ID = 'gemini-voyager-quote-reply-style';

/** A style node owned by one toolbar host; its stop removes this node, never a lookup by id. */
export function createSelectionToolbarStyle(): HTMLStyleElement {
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.classList.add(DARK_READER_SKIP_CLASS);
  style.textContent = selectionToolbarStyles;
  return style;
}

import { DARK_READER_SKIP_CLASS } from '@/core/ui/darkReader';

import highlightStyles from './highlight.css?inline';

const STYLE_ID = 'gv-highlight-style';

export function injectHighlightStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.classList.add(DARK_READER_SKIP_CLASS);
  style.textContent = highlightStyles;
  document.head.appendChild(style);
}

export function removeHighlightStyles(): void {
  document.getElementById(STYLE_ID)?.remove();
}

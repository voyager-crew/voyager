/**
 * The timeline preview's list rows: index, truncated summary with search
 * matches marked, and the starred/active state. DOM only; no panel state.
 */
import { getTranslationSync } from '@/utils/i18n';

import { literalSearchPattern } from './timelineSearchHighlight';
import type { PreviewMarkerData } from './types';

const SUMMARY_MAX_LENGTH = 80;

export interface PreviewListView {
  markers: ReadonlyArray<PreviewMarkerData>;
  query: string;
  activeTurnId: string | null;
  onItemClick: (marker: PreviewMarkerData, event: MouseEvent) => void;
}

/** Replaces the list's rows, or shows the empty state for no messages or no matches. */
export function renderPreviewList(listEl: HTMLElement, view: PreviewListView): void {
  listEl.textContent = '';

  if (view.markers.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'timeline-preview-empty';
    empty.textContent = view.query
      ? getTranslationSync('timelinePreviewNoResults')
      : getTranslationSync('timelinePreviewNoMessages');
    listEl.appendChild(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  const pattern = view.query ? literalSearchPattern(view.query) : null;
  for (const marker of view.markers) {
    fragment.appendChild(createItem(marker, view, pattern));
  }
  listEl.appendChild(fragment);
}

/** Wheel scrolling stays inside the list instead of scrolling the page at either end. */
export function isolateListScroll(listEl: HTMLElement): void {
  listEl.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      e.stopPropagation();
      const { scrollTop, scrollHeight, clientHeight } = listEl;
      const atTop = scrollTop <= 0 && e.deltaY < 0;
      const atBottom = scrollTop + clientHeight >= scrollHeight - 1 && e.deltaY > 0;
      if (atTop || atBottom) {
        e.preventDefault();
      }
    },
    { passive: false },
  );
}

function createItem(
  marker: PreviewMarkerData,
  view: PreviewListView,
  pattern: RegExp | null,
): HTMLElement {
  const item = document.createElement('div');
  item.className = 'timeline-preview-item';
  item.dataset.turnId = marker.id;
  item.tabIndex = 0;
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', String(marker.id === view.activeTurnId));

  if (marker.starred) {
    item.classList.add('starred');
  }
  if (marker.id === view.activeTurnId) {
    item.classList.add('active');
  }

  const indexLabel = document.createElement('span');
  indexLabel.className = 'timeline-preview-index';
  indexLabel.textContent = `${marker.index + 1}`;
  item.appendChild(indexLabel);

  const text = document.createElement('span');
  text.className = 'timeline-preview-text';
  text.setAttribute('dir', 'auto');
  const displayText = truncateText(marker.summary, SUMMARY_MAX_LENGTH);
  if (pattern) {
    appendHighlighted(text, displayText, pattern);
  } else {
    text.textContent = displayText;
  }
  item.appendChild(text);

  item.addEventListener('click', (event) => view.onItemClick(marker, event));

  return item;
}

/** Split text around case-insensitive query matches and wrap each match in <mark>. */
function appendHighlighted(container: HTMLElement, text: string, pattern: RegExp): void {
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    container.append(text.slice(cursor, match.index));
    const mark = document.createElement('mark');
    mark.className = 'timeline-preview-highlight';
    mark.textContent = match[0];
    container.append(mark);
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) {
    container.appendChild(document.createTextNode(text.slice(cursor)));
  }
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 1) + '…';
}

export function handlePreviewListKey(
  e: KeyboardEvent,
  list: HTMLElement,
  search: HTMLInputElement | null,
): void {
  const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('.timeline-preview-item');
  if (!target) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const items = Array.from(list.querySelectorAll<HTMLElement>('.timeline-preview-item'));
    const idx = items.indexOf(target);
    if (idx === -1) return;
    if (e.key === 'ArrowDown' && idx + 1 < items.length) {
      items[idx + 1].focus();
    } else if (e.key === 'ArrowUp') {
      if (idx > 0) items[idx - 1].focus();
      else search?.focus();
    }
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    target.click();
  }
}

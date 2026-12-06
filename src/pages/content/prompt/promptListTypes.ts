import type { PromptItem } from '@/core/types/sync';
import type { TranslationKey } from '@/utils/translations';

import type { PromptLibraryState } from './promptLibraryState';
import type { PromptPreview } from './promptPreview';

export interface PromptListSettings {
  readonly viewMode: 'compact' | 'comfortable';
  readonly insertOnClick: boolean;
  /** Experiment: the row itself takes the drag and its primary action moves to pointerup. */
  readonly rowDrag: boolean;
}

export interface PromptListView {
  renderTags: () => void;
  /** Rebuilds the prompt rows, keeping the scroll position. */
  render: () => void;
  /** Runs any deferred Markdown/KaTeX rendering once the panel becomes visible. */
  flushPendingMarkdown: () => void;
  /** Shows the "more tags below" hint when the tag area overflows. */
  syncTagScrollHint: () => void;
  scheduleTagScrollHint: () => void;
  /** Closes surfaces anchored to a row that is going away. */
  closeTransient: () => void;
  destroy: () => void;
}

export interface PromptListViewOptions {
  list: HTMLElement;
  tagsWrap: HTMLElement;
  /** Holds `tagsWrap` and the scroll hint. */
  tagsWrapOuter: HTMLElement;
  library: PromptLibraryState;
  preview: Pick<PromptPreview, 'attach' | 'hide'>;
  /** Read on every render, so changes apply from the next one. */
  settings: PromptListSettings;
  /** The tag filter saved in an earlier session. */
  savedTags: string[];
  /** Whether the panel is currently open; Markdown/KaTeX stays deferred while hidden. */
  isOpen: () => boolean;
  t: (key: TranslationKey) => string;
  setNotice: (text: string, kind: 'ok' | 'err') => void;
  /** Puts a prompt into the page's composer; false when there is none. */
  insert: (text: string) => boolean;
  getQuery: () => string;
  getTheme: () => string;
  onEdit: (item: PromptItem) => void;
  /** Re-renders whichever view is showing; called after a change made from this view. */
  rerender: () => void;
}

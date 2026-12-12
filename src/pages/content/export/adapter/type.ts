import type { ContentExtractor } from '@/features/export/services/DOMContentExtractor';

export type { ChatGptTurnRole, ChatGptTurnContainer } from '@/core/chatgpt/legacy';

export interface ExportSelectionOptions {
  /** Cancels virtual-list scrolling when the plugin is disabled or the user cancels. */
  readonly signal?: AbortSignal;

  /** Route captured before collection; changing conversations invalidates the export. */
  readonly expectedUrl?: string;
}

/** A read of ChatGPT messages, extracted while each one is mounted. */
export interface ChatGptReadOptions extends ExportSelectionOptions {
  readonly extractor: ContentExtractor;
}

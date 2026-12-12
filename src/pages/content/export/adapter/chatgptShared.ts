/** Helpers shared by the ChatGPT export readers: cancellation, route checks and content merging. */
import { readChatGptAccountKey } from '@/core/chatgpt/account';
import { abortError } from '@/features/conversation/chatgpt/timing';
import type { ExtractedContent } from '@/features/export/services/DOMContentExtractor';

import type { ExportSelectionOptions } from './type';

/** The conversation route with its hash dropped, which ChatGPT changes without leaving the thread. */
export function normalizedConversationUrl(url: string = location.href): string {
  const parsed = new URL(url, location.href);
  return `${parsed.origin}${parsed.pathname}${parsed.search}`;
}

interface ChatGptScope extends ExportSelectionOptions {
  readonly expectedAccountKey?: string | null;
}

/** One page owner across DOM reads, endpoint fallbacks, Library lookups and selection. */
export function captureScope<T extends ChatGptScope>(options: T) {
  return {
    ...options,
    expectedUrl: options.expectedUrl ?? location.href,
    expectedAccountKey:
      options.expectedAccountKey === undefined
        ? readChatGptAccountKey()
        : options.expectedAccountKey,
  };
}

export function scopeIsCurrent(options: ChatGptScope): boolean {
  return (
    (!options.expectedUrl ||
      normalizedConversationUrl(options.expectedUrl) === normalizedConversationUrl()) &&
    (options.expectedAccountKey === undefined ||
      options.expectedAccountKey === readChatGptAccountKey())
  );
}

/** Throws when the export was cancelled or the page moved to another conversation. */
export function assertActive(options: ChatGptScope): void {
  if (options.signal?.aborted) throw abortError();
  if (!scopeIsCurrent(options)) {
    throw new Error('chatgpt_export_conversation_changed');
  }
}

export { wait } from '@/features/conversation/chatgpt/timing';

export function mergeExtractedContent(
  primary: ExtractedContent,
  supplemental: ExtractedContent,
): ExtractedContent {
  return {
    text: [primary.text, supplemental.text].filter(Boolean).join('\n\n'),
    html: [primary.html, supplemental.html].filter(Boolean).join('\n'),
    attachments: [...primary.attachments, ...supplemental.attachments],
    hasImages: primary.hasImages || supplemental.hasImages,
    hasFormulas: primary.hasFormulas || supplemental.hasFormulas,
    hasTables: primary.hasTables || supplemental.hasTables,
    hasCode: primary.hasCode || supplemental.hasCode,
  };
}

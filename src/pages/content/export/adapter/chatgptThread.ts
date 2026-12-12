import { IMAGEGEN_SELECTOR, promptUploads } from '@/core/chatgpt/thread';
import type {
  ContentExtractor,
  ExtractedContent,
} from '@/features/export/services/DOMContentExtractor';

import { mergeExtractedContent } from './chatgptShared';

export {
  TURN_ITEM_SELECTOR,
  USER_BUBBLE_SELECTOR,
  TURN_VERSION_ATTRIBUTES,
  userMessageId,
  assistantMessageId,
  isRendered,
  resolveVisibleConversationRoot,
  readTurnKey,
  mountedTurnItems,
  findMountedTurnItem,
  findThreadExtent,
  readTurnFingerprint,
  hasRenderedThread,
  hasPendingHistory,
  isChatGptThreadGenerating,
  findUserBubble,
  findAssistantReply,
  findReplyHost,
  userSelectionHost,
  hasRenderedContent,
  isItemGenerating,
} from '@/core/chatgpt/thread';

export type ChatGptMessageRole = 'user' | 'assistant';

/** One message of an item, extracted while the item was mounted. */
export interface ChatGptThreadMessage {
  /** `<turn key>:u` or `<turn key>:a`. */
  readonly id: string;
  readonly turnKey: string;
  readonly role: ChatGptMessageRole;
  readonly content: ExtractedContent;
  /** The element that carried the message when it was extracted; may since be unmounted. */
  readonly host: HTMLElement;
  /** The item's {@link readTurnFingerprint} when it was read. */
  readonly fingerprint: string;
  /** Raw prompt bubble hash, captured while mounted and shared with its reply. */
  readonly starHash?: string;
}

/**
 * Extract a prompt. The text comes from the bubble; uploads that ChatGPT may
 * render beside it inside the prompt's block are copied in as well (that
 * placement is unverified live), never its action buttons.
 */
export function extractUserMessage(
  item: Element,
  bubble: HTMLElement,
  extractor: ContentExtractor,
): ExtractedContent {
  const extras = promptUploads(item, bubble);
  if (extras.length === 0) return extractor.extractUserContent(bubble);

  const detached = item.ownerDocument.createElement('div');
  extras.forEach((element) => detached.appendChild(element.cloneNode(true)));
  detached.appendChild(bubble.cloneNode(true));
  return extractor.extractUserContent(detached);
}

/**
 * Extract a reply. Generated-image cards rendered beside the reply inside the
 * item are appended as cloned images only, so their Edit/Share controls never
 * leak into the export (the earlier DOM did this; unverified on the current one).
 * The bridge's `turns.read` reads replies here too and lists generated images
 * as files instead; the export adds them with {@link extractExportedReply}.
 */
export function extractAssistantMessage(
  item: Element,
  reply: HTMLElement,
  extractor: ContentExtractor,
  generated: readonly HTMLImageElement[],
): ExtractedContent {
  const content = extractor.extractAssistantContent(reply);
  const siblingImages = generated.filter(
    (image) => image.closest(IMAGEGEN_SELECTOR) && !reply.contains(image),
  );
  if (siblingImages.length === 0) return content;

  const imageRoot = item.ownerDocument.createElement('div');
  siblingImages.forEach((image) => imageRoot.appendChild(image.cloneNode(true)));
  return mergeExtractedContent(content, extractor.extractAssistantContent(imageRoot));
}

/**
 * Extract a reply for export, with the images ChatGPT generated for it. The
 * gallery's images sit inside preview buttons, which extraction skips, so they
 * are appended as cloned images; a `blob:` source is read locally on export.
 */
export function extractExportedReply(
  item: Element,
  textReply: HTMLElement | null,
  extractor: ContentExtractor,
  generated: readonly HTMLImageElement[],
): ExtractedContent {
  const content = textReply ? extractAssistantMessage(item, textReply, extractor, generated) : null;
  const images = generated.filter((image) => !textReply || !image.closest(IMAGEGEN_SELECTOR));
  if (content && images.length === 0) return content;
  const imageRoot = item.ownerDocument.createElement('div');
  images.forEach((image) => imageRoot.appendChild(image.cloneNode(true)));
  // An image-only reply's body holds just the gallery and its Edit/Share controls.
  const extracted = extractor.extractAssistantContent(imageRoot);
  return content ? mergeExtractedContent(content, extracted) : extracted;
}

export function isEmptyContent(content: ExtractedContent): boolean {
  return !content.text && !content.html && content.attachments.length === 0;
}

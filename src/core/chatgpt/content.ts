import type { ConversationMessage, MessageContent } from '@/core/conversation/reader';
import { renderedCheck, isRenderedNode } from '@/core/utils/renderedElements';
import { USER_LATEX_ORIGINAL_ATTRIBUTE, hasUserLatexRendering } from '@/core/utils/userLatexSource';

import { resolveChatgptReplyBody } from './replyContent';
import { chatgptExportData, chatgptPageData } from './siteData';
import {
  generatedImagesOf,
  TURN_ITEM_SELECTOR,
  usableImageSource,
  userSelectionHost,
} from './thread';

export function extractUserImage(element: HTMLElement): NodeListOf<HTMLImageElement> {
  return element.querySelectorAll('img');
}

export function getUserAttachmentCandidates(element: HTMLElement): HTMLElement[] {
  return Array.from(
    element.querySelectorAll<HTMLElement>(chatgptExportData['export.userAttachments']),
  ).filter((candidate) => {
    const buttonName = candidate
      .querySelector<HTMLElement>(chatgptExportData['export.attachmentAction'])
      ?.getAttribute('aria-label')
      ?.trim();
    // A labelled tile must carry its button's name; the newer resource card labels only the button.
    const name = candidate.getAttribute('aria-label')?.trim() ?? buttonName;
    return !!name && name === buttonName;
  });
}

const USER_TEXT_BLOCK_TAGS = new Set([
  'ADDRESS',
  'BLOCKQUOTE',
  'DIV',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'P',
  'PRE',
]);

function readStructuredText(root: HTMLElement, excluded: ReadonlySet<Element>): string {
  const parts: string[] = [];
  const appendLineBreak = (): void => {
    if (parts.length > 0 && !parts.at(-1)?.endsWith('\n')) parts.push('\n');
  };
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push((node.textContent || '').replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' '));
      return;
    }
    if (!(node instanceof Element) || excluded.has(node)) return;
    // Rendered user LaTeX exports as the source the user typed, as on Gemini;
    // an edited message React repainted exports its new text instead.
    const latex = node.getAttribute(USER_LATEX_ORIGINAL_ATTRIBUTE);
    if (latex !== null && hasUserLatexRendering(node)) {
      parts.push(latex.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' '));
      return;
    }
    if (node.tagName === 'BR') {
      parts.push('\n');
      return;
    }
    const block = USER_TEXT_BLOCK_TAGS.has(node.tagName);
    if (block) appendLineBreak();
    node.childNodes.forEach(visit);
    if (block) appendLineBreak();
  };

  root.childNodes.forEach(visit);
  return parts
    .join('')
    .replace(/[\u200b\u00a0]/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const CONTROLS = 'button, [role="button"]';
const REPLY_EXCLUDED = [
  CONTROLS,
  chatgptPageData.assistantHeading,
  chatgptExportData['export.copyExcluded'],
].join(',');

/** Preserve block and LaTeX source, without attachment names or interactive controls. */
export function chatgptUserText(
  element: HTMLElement,
  attachments = getUserAttachmentCandidates(element),
): string {
  return readStructuredText(
    element,
    new Set([...attachments, ...element.querySelectorAll(CONTROLS)]),
  );
}

/** Read the original media nodes so consumers can inspect load state and blob URLs. */
export function readMessageContent(message: ConversationMessage): MessageContent {
  const { host } = message;
  const item = host.closest<HTMLElement>(TURN_ITEM_SELECTOR);
  const rendered = renderedCheck(isRenderedNode);
  if (message.role === 'user') {
    const unit = item ? userSelectionHost(item, host) : host;
    const candidates = getUserAttachmentCandidates(unit);
    const attachments = candidates.filter(rendered);
    const images = Array.from(extractUserImage(unit)).filter(
      (image) =>
        usableImageSource(image) &&
        rendered(image) &&
        !image.closest('button') &&
        !attachments.some((file) => file.contains(image)),
    );
    return {
      body: host,
      text: chatgptUserText(host, candidates),
      attachments,
      images,
      thoughts: [],
    };
  }

  const body = resolveChatgptReplyBody(host);
  const scope = item ?? host.closest(chatgptExportData['export.legacyContainer']) ?? host;
  const images = Array.from(host.querySelectorAll('img')).filter(
    (image) => usableImageSource(image) && rendered(image) && !image.closest('button'),
  );
  return {
    body,
    text: readStructuredText(body, new Set(body.querySelectorAll(REPLY_EXCLUDED))),
    images: Array.from(new Set([...images, ...generatedImagesOf(scope, rendered)])),
    attachments: [],
    thoughts: [],
  };
}

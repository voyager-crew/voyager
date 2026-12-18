import type { ConversationMessage, MessageContent } from '@/core/conversation/reader';
import { filterTopLevel } from '@/core/utils/array';
import { MESSAGE_ARTIFACTS, messageText } from '@/core/utils/messageContent';
import { isRendered, isVisuallyVisible, queryAll } from '@/core/utils/renderedElements';

import { getBundledGeminiSelectorView, getGeminiSelectorView } from '../selectors';
import { GEMINI_ASSISTANT_TURN_HOSTS, GEMINI_REACT_REPLY_HOST } from '../turnOwners';
import { generatedImageOwner } from './generatedImageOwner';
import { GEMINI_PACKAGED_CONTENT, GEMINI_THOUGHTS } from './packaged';
import { readGeminiUserLines, resolveGeminiAnswerElement } from './reads';

export function readGeminiUserImages(element: HTMLElement): NodeListOf<HTMLImageElement> {
  return element.querySelectorAll(GEMINI_PACKAGED_CONTENT['export.userImages'].join(','));
}

export function readGeminiUserAttachments(element: HTMLElement): HTMLElement[] | undefined {
  const uploadedFiles = Array.from(
    element.querySelectorAll<HTMLElement>(
      GEMINI_PACKAGED_CONTENT['export.uploadedFiles'].join(','),
    ),
  );
  if (uploadedFiles.length > 0) return uploadedFiles;

  const filePreviews = Array.from(
    element.querySelectorAll<HTMLElement>(GEMINI_PACKAGED_CONTENT['export.filePreviews'].join(',')),
  );
  return filePreviews.length > 0 ? filePreviews : undefined;
}

function isAvatarOrIcon(img: HTMLImageElement): boolean {
  const actionBars = getGeminiSelectorView().profiles['responseActions.bars'].join(', ');
  if (img.closest(`mat-icon, .avatar, bard-avatar, ${actionBars}`)) return true;
  const src = img.getAttribute('src') ?? '';
  if (/avatar|profile|favicon/i.test(src)) return true;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  return w > 0 && h > 0 && w <= 48 && h <= 48;
}

export function queryGeminiMediaImages(root: HTMLElement): HTMLImageElement[] {
  return queryAll<HTMLImageElement>(root, 'img').filter(
    (img) =>
      isRendered(img) &&
      !img.closest(GEMINI_THOUGHTS) &&
      !isAvatarOrIcon(img) &&
      (Boolean(generatedImageOwner(img)) ||
        Boolean(img.closest('single-image, .generated-images, [data-full-size-image-uri]')) ||
        (img.getAttribute('src') ?? '').includes('googleusercontent.com')),
  );
}

/** Angular can put the panel beside its sole response. Never widen a React
 * reply to its enclosing article, which can contain an entire conversation. */
export function readGeminiThoughts(turn: HTMLElement): HTMLElement[] {
  const container = turn.closest<HTMLElement>('.conversation-container');
  const scope =
    turn.closest<HTMLElement>(GEMINI_REACT_REPLY_HOST) ??
    (container && container.querySelectorAll(GEMINI_ASSISTANT_TURN_HOSTS).length === 1
      ? container
      : turn);
  const hosts = filterTopLevel(queryAll<HTMLElement>(scope, GEMINI_THOUGHTS).filter(isRendered));
  const answers = getBundledGeminiSelectorView().profiles['content.answer'].join(', ');
  return hosts.map(
    (host) =>
      host.querySelector<HTMLElement>('.thoughts-content') ??
      host.querySelector<HTMLElement>('[data-test-id="thoughts-content"], ' + answers) ??
      host,
  );
}

const LOADING =
  'mat-progress-spinner, mat-progress-bar, .loading-indicator, [aria-busy="true"], bard-avatar.thinking';
const ACTIVITY = LOADING + ', [data-thinking="true"]';

/** A pending reply may be followed by an orphan or another prompt. Scan for
 * activity once, ignoring unrelated progress bars in the composer or sidebar. */
export function hasGeminiReplyActivity(
  root: HTMLElement,
  assistants?: ReadonlySet<HTMLElement>,
  ignore?: (element: HTMLElement) => boolean,
): boolean {
  const active = (element: HTMLElement) => {
    if (ignore?.(element)) return false;
    if (assistants) {
      let owner: HTMLElement | null = element;
      while (owner && !assistants.has(owner)) owner = owner.parentElement;
      if (!owner) return false;
    }
    return element.matches(LOADING)
      ? isVisuallyVisible(element)
      : element.matches(GEMINI_THOUGHTS) && isRendered(element);
  };
  return (
    (root.matches(ACTIVITY) && active(root)) || queryAll<HTMLElement>(root, ACTIVITY).some(active)
  );
}

export function readGeminiBodyText(body: HTMLElement, skip?: (node: Element) => boolean): string {
  const ignored = [
    MESSAGE_ARTIFACTS,
    ...getBundledGeminiSelectorView().profiles['responseActions.bars'],
    GEMINI_PACKAGED_CONTENT['export.attachmentPreviewOwner'],
    '.response-footer, .gv-timestamp, .cdk-visually-hidden, [hidden], [aria-hidden="true"]',
  ].join(', ');
  return messageText(body, ignored, {
    skip,
    replace: (node) => (node.localName === 'br' ? '\n' : null),
  });
}

export function readGeminiAssistantBody(host: HTMLElement): HTMLElement {
  const body = resolveGeminiAnswerElement(host);
  return body.closest(GEMINI_THOUGHTS) ? host : body;
}

export function readGeminiAssistantText(host: HTMLElement): string {
  return readGeminiBodyText(readGeminiAssistantBody(host));
}

export function readGeminiMessageContent(message: ConversationMessage): MessageContent {
  const { host } = message;
  if (message.role === 'user') {
    const lines = Array.from(readGeminiUserLines(host));
    return {
      body: host,
      text: lines.length
        ? lines.map((line) => readGeminiBodyText(line)).join('\n')
        : readGeminiBodyText(host),
      images: Array.from(readGeminiUserImages(host)),
      attachments: readGeminiUserAttachments(host) ?? [],
      thoughts: [],
    };
  }
  const body = readGeminiAssistantBody(host);
  return {
    body,
    text: readGeminiBodyText(body),
    images: queryGeminiMediaImages(host),
    attachments: queryAll<HTMLElement>(host, 'audio, video, a[download]').filter(
      (node) => isRendered(node) && !node.closest(GEMINI_THOUGHTS),
    ),
    thoughts: readGeminiThoughts(host),
  };
}

import { chatgptSignalSelector } from '@/core/selectors/chatgptSignals';
import { filterTopLevel } from '@/core/utils/array';
import { renderedCheck, isRendered, isRenderedNode, queryAll } from '@/core/utils/renderedElements';
import { textWithLatexSource } from '@/core/utils/userLatexSource';
import { normalizeForCompare } from '@/core/utils/visibleText';
import type { ExportCrawlExtent } from '@/features/plugins/sites/sections/exportCrawlData';

import { chatgptStreamingSelector } from './exportLocators';
import { chatgptHistoryPendingSelector, chatgptThreadListSelector } from './historyLocators';
import { chatgptExportData, chatgptPageData, CHATGPT_USER_BUBBLE } from './siteData';
import { chatgptTurnSelector } from './turnSelector';

/**
 * ChatGPT's thread DOM as measured live (October 2026).
 *
 * - The conversation is a virtual list of `[data-turn-key]` items. Each item is
 *   one exchange: a user prompt (`[data-user-message-bubble]`) and/or an
 *   assistant reply (`[data-chatgpt-selection-message-id]`, at most one per
 *   item and never on the user side). Whole items mount and unmount as the
 *   thread scrolls; only a handful are in the DOM at a time.
 * - The items sit in a box sized to the whole loaded list (the item's ancestor
 *   directly under `[data-chatgpt-conversation-selection-target]`): its top is
 *   the first item's top, its bottom the last item's bottom.
 * - An item's key is its prompt's message id; the prompt and reply blocks list
 *   their message ids in `data-chatgpt-search-message-ids`. Regenerating a
 *   reply keeps the key and changes the reply's id.
 * - Older history is paginated: while more exists, a `[role="status"]` spinner
 *   sits above the first item and the next page loads when it scrolls in.
 * - Conversations opened earlier in the tab stay in the DOM under a
 *   `display: none` ancestor, each with its own `main`.
 */
export const TURN_ITEM_SELECTOR = chatgptExportData['export.turnItem'];
const TURN_KEY_ATTRIBUTE = 'data-turn-key';
export const USER_BUBBLE_SELECTOR = CHATGPT_USER_BUBBLE;
/** The block that holds a prompt's bubble, its uploads and its action row. */
const USER_BLOCK_SELECTOR = chatgptExportData['export.userUnit'];
export const REPLY_ID_ATTRIBUTE = 'data-chatgpt-selection-message-id';
const MESSAGE_IDS_ATTRIBUTE = 'data-chatgpt-search-message-ids';
/** The attributes {@link readTurnKey} and {@link readTurnFingerprint} read. */
export const TURN_VERSION_ATTRIBUTES: readonly string[] = [
  TURN_KEY_ATTRIBUTE,
  MESSAGE_IDS_ATTRIBUTE,
  REPLY_ID_ATTRIBUTE,
];
const ROOT_CANDIDATES = chatgptExportData['export.roots'];
export const USER_UNIT_SELECTOR = chatgptPageData.userUnit;
const ASSISTANT_UNIT_SELECTOR = chatgptPageData.assistantUnit;
const ASSISTANT_HEADING_SELECTOR = chatgptPageData.assistantHeading;
const TURN_STATE_ATTRIBUTE = chatgptPageData.turnStateAttribute;
const TURN_STATE_COMPLETE = chatgptPageData.turnStateComplete;

// Unverified on the live DOM: no upload or streaming reply was on screen when
// the selectors above were measured. These are the earlier DOM's selectors,
// kept so those cases still export if ChatGPT kept them.
export const IMAGEGEN_SELECTOR = chatgptExportData['export.imageGeneration'];
/**
 * A generated image as measured live (December 2026): the reply's
 * `[data-response-body="<message id>"]` holds a `generated-image-gallery` of
 * `button[data-testid="generated-image-preview"] > img[src^="blob:"]`. A reply
 * that is only an image renders no `[data-chatgpt-selection-message-id]` text.
 */
const GENERATED_IMAGE_SELECTOR = `${chatgptExportData['export.generatedImagePreview']} img`;
const RESPONSE_BODY_SELECTOR = chatgptExportData['export.responseBody'];
const STOP_GENERATING_SELECTOR = [
  '[data-testid="stop-button"]',
  'button[aria-label*="stop generating" i]',
  'button[aria-label*="停止生成"]',
].join(',');
const RENDERED_CONTENT_SELECTOR =
  'img, svg, canvas, pre, table, [data-math-source], [role="math"], .katex';

export function userMessageId(turnKey: string): string {
  return `${turnKey}:u`;
}

export function assistantMessageId(turnKey: string): string {
  return `${turnKey}:a`;
}

export { isRendered, normalizeForCompare };

/** One synchronous scan. Reprove selectors and visibility after any asynchronous wait. */
export function chatGptTurnRead(doc: Document) {
  return {
    rendered: renderedCheck(isRenderedNode),
    user: chatgptTurnSelector('userTurn', doc),
    assistant: chatgptTurnSelector('assistantTurn', doc),
  };
}

export type TurnRead = ReturnType<typeof chatGptTurnRead>;

/** The conversation's `main`, skipping cached pages ChatGPT keeps hidden. */
export function resolveVisibleConversationRoot(
  doc: Document = document,
  rendered = isRendered,
): HTMLElement {
  for (const selector of ROOT_CANDIDATES) {
    for (const element of doc.querySelectorAll<HTMLElement>(selector)) {
      if (rendered(element)) return element;
    }
  }
  return doc.body;
}

export function readTurnKey(item: Element): string {
  return item.getAttribute(TURN_KEY_ATTRIBUTE)?.trim() ?? '';
}

/** Mounted items in DOM (= conversation) order, one per key. */
export function mountedTurnItems(
  root: ParentNode,
  rendered = renderedCheck(isRenderedNode),
): HTMLElement[] {
  const seen = new Set<string>();
  const items: HTMLElement[] = [];
  for (const item of root.querySelectorAll<HTMLElement>(TURN_ITEM_SELECTOR)) {
    const key = readTurnKey(item);
    if (!key || seen.has(key)) continue;
    if (item.parentElement?.closest(TURN_ITEM_SELECTOR)) continue;
    if (!rendered(item)) continue;
    seen.add(key);
    items.push(item);
  }
  return items;
}

export function findMountedTurnItem(
  root: ParentNode,
  turnKey: string,
  rendered = isRendered,
): HTMLElement | null {
  if (!turnKey) return null;
  for (const item of root.querySelectorAll<HTMLElement>(TURN_ITEM_SELECTOR)) {
    if (
      readTurnKey(item) === turnKey &&
      !item.parentElement?.closest(TURN_ITEM_SELECTOR) &&
      rendered(item)
    )
      return item;
  }
  return null;
}

/**
 * The box sized to the whole loaded list, or null when the item is not in one.
 * The item is mounted at its place in it, so the box shows where unmounted
 * items lie. It is the outermost ancestor below the list that draws a box:
 * ChatGPT wraps that box in a `display: contents` element (measured live,
 * November 2026), which measures 0×0 at the viewport origin (#1071).
 * `directChild` takes the list's direct child instead, as before then.
 */
export function findThreadExtent(
  item: Element,
  mode: ExportCrawlExtent = 'outermostBox',
): HTMLElement | null {
  const list = item.parentElement?.closest(chatgptThreadListSelector(item));
  if (!list) return null;
  if (mode === 'directChild') {
    // The layout before November 2026: the box is the list's direct child.
    let node: Element | null = item.parentElement;
    while (node && node.parentElement !== list) node = node.parentElement;
    return node instanceof HTMLElement ? node : null;
  }
  let extent: HTMLElement | null = null;
  for (let node = item.parentElement; node && node !== list; node = node.parentElement) {
    if (
      node instanceof HTMLElement &&
      node.ownerDocument.defaultView?.getComputedStyle(node).display !== 'contents'
    ) {
      extent = node;
    }
  }
  return extent;
}

export function hashText(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index++) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/**
 * Which version of an item is mounted: the message ids of its prompt and
 * reply, so a regenerated reply or another branch under the same key reads
 * differently. Falls back to a hash of the text for an item without ids.
 */
export function readTurnFingerprint(item: Element, read?: TurnRead): string {
  const ids = new Set<string>();
  for (const unit of item.querySelectorAll(`[${MESSAGE_IDS_ATTRIBUTE}]`)) {
    for (const id of unit.getAttribute(MESSAGE_IDS_ATTRIBUTE)?.split(/\s+/) ?? []) {
      if (id) ids.add(id);
    }
  }
  for (const reply of item.querySelectorAll(
    read?.assistant ?? chatgptTurnSelector('assistantTurn', item.ownerDocument),
  )) {
    const id = reply.getAttribute(REPLY_ID_ATTRIBUTE)?.trim();
    if (id) ids.add(id);
  }
  if (ids.size > 0) return `ids:${Array.from(ids).sort().join(' ')}`;
  return `text:${hashText(textWithLatexSource(item).trim())}`;
}

/** Whether a rendered ChatGPT thread (the current DOM) is present. */
export function hasRenderedThread(doc: Document = document): boolean {
  return conversationItems(doc).length > 0;
}

/**
 * ChatGPT shows a "Loading older messages" spinner above the first item while
 * older history remains to be loaded (measured live: a `[role="status"]` in the
 * list wrapper, before the items). Statuses elsewhere in `main`, such as
 * sr-only live regions or one inside a streaming item, do not count.
 */
export function hasPendingHistory(root: ParentNode, firstItem: Element | null): boolean {
  const scope = firstItem?.closest(chatgptThreadListSelector(root)) ?? root;
  for (const status of scope.querySelectorAll(chatgptHistoryPendingSelector(scope, firstItem))) {
    if (status.closest(TURN_ITEM_SELECTOR)) continue;
    if (!isRendered(status)) continue;
    if (
      !firstItem ||
      status.compareDocumentPosition(firstItem) & Node.DOCUMENT_POSITION_FOLLOWING
    ) {
      return true;
    }
  }
  return false;
}

export function isChatGptThreadGenerating(root: ParentNode = document): boolean {
  const selector = [
    STOP_GENERATING_SELECTOR,
    chatgptStreamingSelector(false, root),
    TURN_ITEM_SELECTOR + '[' + TURN_STATE_ATTRIBUTE + '="in_progress"]',
    TURN_ITEM_SELECTOR + ' [' + TURN_STATE_ATTRIBUTE + '="in_progress"]',
  ].join(',');
  return Array.from(root.querySelectorAll(selector)).some(isRendered);
}

function turnMember(item: Element, selector: string, rendered = isRendered): HTMLElement | null {
  for (const candidate of queryAll<HTMLElement>(item, selector)) {
    if (candidate.closest(TURN_ITEM_SELECTOR) === item && rendered(candidate)) return candidate;
  }
  return null;
}

export function findUserBubble(
  item: Element,
  selector = chatgptTurnSelector('userTurn', item.ownerDocument),
  rendered = isRendered,
): HTMLElement | null {
  return turnMember(item, selector, rendered);
}

export function findAssistantReply(item: Element, read?: TurnRead): HTMLElement | null {
  return turnMember(
    item,
    read?.assistant ?? chatgptTurnSelector('assistantTurn', item.ownerDocument),
    read?.rendered,
  );
}

export function generatedImagesOf(
  item: Element,
  rendered = renderedCheck(isRenderedNode),
): HTMLImageElement[] {
  return Array.from(
    item.querySelectorAll<HTMLImageElement>(
      [GENERATED_IMAGE_SELECTOR, IMAGEGEN_SELECTOR + ' img'].join(','),
    ),
  ).filter(
    (image) =>
      usableImageSource(image) &&
      rendered(image) &&
      (!item.matches(TURN_ITEM_SELECTOR) || image.closest(TURN_ITEM_SELECTOR) === item) &&
      !image.closest(USER_UNIT_SELECTOR) &&
      !image.closest(USER_BUBBLE_SELECTOR),
  );
}

/**
 * A reply that is only generated images (#1128): the response body that holds
 * them, else the smallest element inside the item that holds them all.
 */
export function findImageOnlyReply(
  item: Element,
  images = generatedImagesOf(item),
): HTMLElement | null {
  if (images.length === 0) return null;
  const body = images[0].closest<HTMLElement>(RESPONSE_BODY_SELECTOR);
  let node: HTMLElement | null = body && item.contains(body) ? body : images[0].parentElement;
  while (node && node !== item && !images.every((image) => node?.contains(image))) {
    node = node.parentElement;
  }
  return node && node !== item && item.contains(node) ? node : null;
}

/** The element that carries the item's reply: its text reply, else its generated images. */
export function findReplyHost(item: Element, read?: TurnRead): HTMLElement | null {
  return (
    findAssistantReply(item, read) ??
    findImageOnlyReply(item, generatedImagesOf(item, read?.rendered))
  );
}

/** Where a prompt's selection checkbox goes: its whole block, not just the bubble. */
export function userSelectionHost(item: Element, bubble: HTMLElement): HTMLElement {
  const unit = bubble.closest<HTMLElement>(USER_BLOCK_SELECTOR);
  return unit && item.contains(unit) ? unit : bubble;
}

export function hasRenderedContent(element: Element): boolean {
  return (
    (element.textContent?.trim().length ?? 0) > 0 ||
    element.querySelector(RENDERED_CONTENT_SELECTOR) !== null
  );
}

/**
 * Whether the thread is changing under the crawl: the item carries a streaming
 * marker, or the composer shows a stop button (a reply started mid-crawl).
 */
export function isItemGenerating(root: ParentNode, item: Element): boolean {
  const selector = chatgptStreamingSelector(false, item);
  if (item.matches(selector) || Array.from(item.querySelectorAll(selector)).some(isRendered))
    return true;
  return isChatGptThreadGenerating(root);
}

export function usableImageSource(image: HTMLImageElement): boolean {
  const src = image.getAttribute('src')?.trim() ?? '';
  return src.length > 0 && src !== 'about:blank';
}

/** Uploads beside a prompt, excluding buttons and nested copies. */
export function promptUploads(item: Element, bubble: HTMLElement): Element[] {
  const unit = userSelectionHost(item, bubble);
  return unit === bubble
    ? []
    : filterTopLevel(
        Array.from(unit.querySelectorAll(chatgptExportData['export.uploadCandidates'])).filter(
          (element) =>
            !bubble.contains(element) &&
            !element.closest('button') &&
            (!item.isConnected || isRendered(element)),
        ),
      );
}

export function conversationItems(
  doc: Document = document,
  rendered = renderedCheck(isRenderedNode),
): HTMLElement[] {
  const root = resolveVisibleConversationRoot(doc, rendered);
  return root ? mountedTurnItems(root, rendered) : [];
}

export function findItem(turnKey: string): HTMLElement | null {
  return findMountedTurnItem(resolveVisibleConversationRoot(), turnKey);
}

export function promptOf(item: HTMLElement, read?: TurnRead): HTMLElement | null {
  return (
    findUserBubble(item, read?.user, read?.rendered) ??
    turnMember(item, USER_UNIT_SELECTOR, read?.rendered)
  );
}

/** The block a prompt renders in, which holds no text bubble for a file or a comment alone. */
export function findUserUnit(item: Element): HTMLElement | null {
  return item.querySelector<HTMLElement>(
    `h4[data-conversation-role="user"] + [data-chatgpt-search-unit-key]:has(img), ${USER_UNIT_SELECTOR}`,
  );
}

function textReplyOf(item: HTMLElement, read?: TurnRead): HTMLElement | null {
  return (
    findAssistantReply(item, read) ?? turnMember(item, ASSISTANT_UNIT_SELECTOR, read?.rendered)
  );
}

/**
 * The reply element of an item: the selection target, else its `:assistant`
 * unit. A reply that is only a generated image renders neither (#1128): its
 * response body stands in for it. Its turn must also read `complete`: the
 * image shows while the turn is still `in_progress` (see the ops' turn-state checks).
 */
export function findReply(item: HTMLElement, read?: TurnRead): HTMLElement | null {
  return (
    textReplyOf(item, read) ?? findImageOnlyReply(item, generatedImagesOf(item, read?.rendered))
  );
}

/** Whether the item's reply is generated images only, with no text reply element. */
export function isImageOnlyReply(item: HTMLElement): boolean {
  return textReplyOf(item) === null && findImageOnlyReply(item) !== null;
}

/** The reply's message id, from the selection target or its unit's message ids. */
export function replyIdOf(reply: HTMLElement): string | null {
  const own = reply.getAttribute(REPLY_ID_ATTRIBUTE)?.trim();
  if (own) return own;
  const unit = reply.closest(`[${MESSAGE_IDS_ATTRIBUTE}]`);
  return unit?.getAttribute(MESSAGE_IDS_ATTRIBUTE)?.trim().split(/\s+/)[0] || null;
}

/** The turn whose reply id or turn key is `key`, with its reply. */
export function findReplyByKey(key: string): { item: HTMLElement; reply: HTMLElement } | null {
  const read = chatGptTurnRead(document);
  for (const item of conversationItems(document, read.rendered)) {
    const reply = findReply(item, read);
    if (!reply) continue;
    if (replyIdOf(reply) === key || readTurnKey(item) === key) return { item, reply };
  }
  return null;
}

/** The reply's text without the localized role heading. */
export function replyTextOf(reply: HTMLElement): string {
  if (!reply.querySelector(ASSISTANT_HEADING_SELECTOR))
    return normalizeForCompare(reply.textContent ?? '');
  const text: string[] = [];
  const walker = reply.ownerDocument.createTreeWalker(
    reply,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode: (node) => {
        if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
        return node.matches(ASSISTANT_HEADING_SELECTOR)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP;
      },
    },
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    text.push(node.nodeValue ?? '');
  return normalizeForCompare(text.join(''));
}

/** `complete`, another observed value, or `null` when the item carries no turn state. */
export function turnStateOf(item: HTMLElement): string | null {
  const nodes = [item, ...queryAll<HTMLElement>(item, `[${TURN_STATE_ATTRIBUTE}]`)].filter(
    (node) =>
      node.hasAttribute(TURN_STATE_ATTRIBUTE) &&
      node.closest(TURN_ITEM_SELECTOR) === item &&
      isRendered(node),
  );
  if (nodes.length === 0) return null;
  const pending = nodes
    .map((node) => node.getAttribute(TURN_STATE_ATTRIBUTE) ?? '')
    .find((value) => value !== TURN_STATE_COMPLETE);
  return pending ?? TURN_STATE_COMPLETE;
}

export function isCompleteTurnState(state: string | null): boolean {
  return state === TURN_STATE_COMPLETE;
}

/**
 * Whether the item's turn state allows its reply to count as finished: a turn
 * without one passes, except an image-only reply, whose image shows while the
 * turn is still `in_progress` and no stop control appears (measured December 2026).
 */
export function turnStateAllowsFinish(item: HTMLElement, state: string | null): boolean {
  return state === null ? !isImageOnlyReply(item) : isCompleteTurnState(state);
}

export function hasThinkingSignal(item: HTMLElement): boolean {
  return queryAll<HTMLElement>(item, chatgptSignalSelector('actions.thinking', item)).some(
    isRendered,
  );
}

/** Which thinking or streaming markers show in the item, for a failure's evidence. */
export function thinkingSignalsOf(item: HTMLElement): string[] {
  return chatgptSignalSelector('actions.thinking', item)
    .split(', ')
    .filter((selector) => queryAll<HTMLElement>(item, selector).some(isRendered));
}

const ACTION_SCOPE_MAX_PARENT_DEPTH = 6;
function actionScope(reply: HTMLElement): HTMLElement | null {
  const turn = reply.closest<HTMLElement>(TURN_ITEM_SELECTOR);
  if (turn) return turn;
  let scope: HTMLElement | null = reply;
  for (let depth = 0; scope && depth < ACTION_SCOPE_MAX_PARENT_DEPTH; depth += 1) {
    scope = scope.parentElement;
  }
  return scope;
}

/**
 * The reply's action row (copy, read aloud, regenerate).
 * Labels are localized, so any button after the reply in its turn counts: the
 * prompt's own buttons come before it.
 */
export function replyActions(reply: HTMLElement): Element[] {
  const scope = actionScope(reply);
  if (!scope) return [];
  return Array.from(scope.querySelectorAll(chatgptPageData.replyActions)).filter(
    (button) =>
      !reply.contains(button) &&
      isRendered(button) &&
      !!(reply.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING),
  );
}

export function hasReplyActions(reply: HTMLElement): boolean {
  return replyActions(reply).length > 0;
}

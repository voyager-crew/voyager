import {
  assistantMessageId,
  chatGptTurnRead,
  findAssistantReply,
  findImageOnlyReply,
  generatedImagesOf,
  findMountedTurnItem,
  findUserBubble,
  hasRenderedContent,
  promptUploads,
  isChatGptThreadGenerating,
  isItemGenerating,
  readTurnFingerprint,
  resolveVisibleConversationRoot,
  userMessageId,
  userSelectionHost,
} from '@/core/chatgpt/thread';
import { chatGptTurnHash } from '@/features/savedLibrary/exportStars';

import { type ChatGptHistoryReader, apiTurnMessages, chatGptHistory } from './chatgptHistoryApi';
import { type ScrollViewBehavior, createScrollView } from './chatgptScrollView';
import { captureScope, assertActive, scopeIsCurrent, wait } from './chatgptShared';
import {
  type ChatGptThreadMessage,
  extractExportedReply,
  extractUserMessage,
  isEmptyContent,
} from './chatgptThread';
import type { ChatGptReadOptions } from './type';

/**
 * Walk ChatGPT's virtualized thread from its first turn to its last and
 * extract every item while it is mounted.
 *
 * Completeness rests on these checks, and any failure throws rather than
 * returning a shorter list:
 * - settled: a window is read only once its items cover the part of the list
 *   inside the viewport and hold still, so a window left mounted from an
 *   earlier scroll position is never taken for the current one;
 * - start: older history is loaded until ChatGPT's history spinner is gone,
 *   and the first mounted item starts where the list box starts. When older
 *   turns remain but no page arrives for the stall timeout (ChatGPT loads
 *   older pages only on a trusted wheel or touch, or answers slowly), the
 *   crawl starts at the first loaded item and the turns before it come from
 *   ChatGPT's conversation endpoint, read along that item's own branch.
 *   Pages that arrive later land before that item and are not read again;
 * - no gaps: every scroll keeps the last recorded item mounted, so each new
 *   window continues the previous one. A window without it is retried with a
 *   shorter step, then fails;
 * - one branch: an item seen again must carry the message ids it was read
 *   with, so a regenerated reply or a branch switch fails the crawl;
 * - end: the last mounted item ends where the list box ends.
 */

export interface ChatGptCrawlTiming {
  /** Interval between DOM reads. */
  readonly pollMs: number;
  /** A window counts as mounted once it covers the viewport and holds this long. */
  readonly settleMs: number;
  /** Longest wait for a window to settle or an item's content to appear. */
  readonly mountTimeoutMs: number;
  /** The top of the thread must hold this long, spinner gone, to count as fully loaded. */
  readonly historyIdleMs: number;
  /** Longest wait for a pending history page to make progress. */
  readonly historyStallMs: number;
  readonly maxSteps: number;
}

export const DEFAULT_CHATGPT_CRAWL_TIMING: ChatGptCrawlTiming = {
  pollMs: 50,
  settleMs: 150,
  mountTimeoutMs: 2500,
  historyIdleMs: 1000,
  historyStallMs: 10000,
  maxSteps: 5000,
};

/** Which shipped page measurement the crawl uses; remote site data can switch them. */
export type ChatGptCrawlBehavior = ScrollViewBehavior;

export const DEFAULT_CHATGPT_CRAWL_BEHAVIOR: ChatGptCrawlBehavior = {
  extent: 'outermostBox',
  upwardScroll: 'wheelRelease',
  direction: 'auto',
};

export interface ChatGptCrawlOptions extends ChatGptReadOptions {
  readonly timing?: Partial<ChatGptCrawlTiming>;
  readonly behavior?: Partial<ChatGptCrawlBehavior>;
  /** Called with the number of turns read so far, after each one. */
  readonly onProgress?: (turns: number) => void;
  /** Reads the turns ChatGPT will not load; the page's shared reader by default. */
  readonly history?: ChatGptHistoryReader;
}

const MAX_GAP_RETRIES = 6;
/**
 * Loading older history only ever reaches new states. Returning to states seen
 * before this often means the page keeps pulling the scroller elsewhere (a pin
 * to the newest turn the scroll cannot release), which would never settle.
 */
const MAX_HISTORY_REVISITS = 10;

interface CrawlContext {
  readonly root: HTMLElement;
  readonly view: ReturnType<typeof createScrollView>;
  readonly options: ChatGptCrawlOptions;
  readonly timing: ChatGptCrawlTiming;
}

/**
 * Wait until the mounted window covers the viewport and stops changing.
 * Throws when it does not within the mount timeout.
 */
async function settleWindow(context: CrawlContext, loadedFrom: string | null) {
  const { view, timing, options } = context;
  const startedAt = Date.now();
  let signature = '';
  let stableSince = startedAt;
  while (Date.now() - startedAt < timing.mountTimeoutMs) {
    await wait(timing.pollMs, options.signal);
    assertActive(options);
    const mounted = view.readWindow(loadedFrom);
    if (mounted.signature !== signature || !mounted.covered) {
      signature = mounted.signature;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= timing.settleMs) {
      return mounted;
    }
  }
  throw new Error('chatgpt_export_thread_unsettled');
}

/**
 * Return the first loaded turn key for the history endpoint when pagination
 * stalls. A missing spinner alone cannot prove that older turns have loaded.
 */
async function loadFullHistory(context: CrawlContext): Promise<string | null> {
  const { view, timing, options } = context;
  let signature = '';
  let changedAt = Date.now();
  const seen = new Set<string>();
  let revisits = 0;
  for (;;) {
    assertActive(options);
    view.scrollToStart();
    await wait(timing.pollMs, options.signal);
    assertActive(options);
    const head = view.historyHead();
    const next = head.signature;
    if (next !== signature) {
      if (seen.has(next) && ++revisits > MAX_HISTORY_REVISITS) {
        throw new Error('chatgpt_export_thread_unsettled');
      }
      seen.add(next);
      signature = next;
      changedAt = Date.now();
      continue;
    }
    const idleFor = Date.now() - changedAt;
    if (idleFor >= timing.historyIdleMs && head.atStart()) return null;
    if (idleFor >= timing.historyStallMs) {
      if (head.key) return head.key;
      throw new Error('chatgpt_export_history_unavailable');
    }
  }
}

interface CapturedItem {
  readonly messages: ChatGptThreadMessage[];
  readonly fingerprint: string;
}

/** Extract one item's messages, waiting briefly for content that is still mounting. */
async function captureItem(context: CrawlContext, key: string): Promise<CapturedItem> {
  const { root, timing, options } = context;
  const deadline = Date.now() + timing.mountTimeoutMs;
  for (;;) {
    assertActive(options);
    const read = chatGptTurnRead(root.ownerDocument);
    const item = findMountedTurnItem(root, key, read.rendered);
    if (!item) throw new Error(`chatgpt_export_message_unavailable:${key}`);
    if (isItemGenerating(root, item)) throw new Error('chatgpt_export_response_still_generating');

    const bubble = findUserBubble(item, read.user, read.rendered);
    const textReply = findAssistantReply(item, read);
    const images = generatedImagesOf(item, read.rendered);
    const reply = textReply ?? findImageOnlyReply(item, images);
    const hasReply = reply && hasRenderedContent(reply);
    const hasPrompt =
      bubble && (hasRenderedContent(bubble) || promptUploads(item, bubble).length > 0);
    const ready =
      (bubble !== null || reply !== null) && (!bubble || hasPrompt) && (!reply || hasReply);
    if (ready || Date.now() >= deadline) {
      const fingerprint = readTurnFingerprint(item, read);
      if (!bubble && !reply) {
        // Not a message item. One that shows content has a shape this export
        // does not know, so dropping it would lose part of the conversation.
        if (hasRenderedContent(item)) throw new Error(`chatgpt_export_message_unavailable:${key}`);
        return { messages: [], fingerprint };
      }
      // A bubble or reply still empty after the wait is blank in ChatGPT too.
      const messages: ChatGptThreadMessage[] = [];
      const starHash = bubble ? chatGptTurnHash(bubble) : undefined;
      if (bubble && hasPrompt) {
        const content = extractUserMessage(item, bubble, options.extractor);
        if (!isEmptyContent(content)) {
          messages.push({
            id: userMessageId(key),
            turnKey: key,
            role: 'user',
            content,
            host: userSelectionHost(item, bubble),
            fingerprint,
            starHash,
          });
        }
      }
      if (hasReply) {
        const content = extractExportedReply(item, textReply, options.extractor, images);
        if (!isEmptyContent(content)) {
          messages.push({
            id: assistantMessageId(key),
            turnKey: key,
            role: 'assistant',
            content,
            host: reply,
            fingerprint,
            starHash,
          });
        }
      }
      return { messages, fingerprint };
    }
    await wait(timing.pollMs, options.signal);
  }
}

async function walkThread(
  context: CrawlContext,
  loadedFrom: string | null,
): Promise<ChatGptThreadMessage[]> {
  const { root, view, timing, options } = context;
  const fingerprints = new Map<string, string>();
  let tail: string | undefined;
  const messages: ChatGptThreadMessage[] = [];
  let gapRetries = 0;

  // Start at the first loaded item, not the top: a viewport shorter than the
  // blank room above it never covers the list there, older pages that arrive
  // late land above it without moving it, and the top would ask for more.
  view.scrollToStart(loadedFrom);
  for (let step = 0; ; step++) {
    if (step > timing.maxSteps) throw new Error('chatgpt_export_thread_incomplete');
    const mounted = await settleWindow(context, loadedFrom);
    const { keys } = mounted;
    const read = fingerprints.size ? chatGptTurnRead(root.ownerDocument) : undefined;
    mounted.items.forEach((item, index) => {
      const recorded = fingerprints.get(keys[index]);
      if (recorded !== undefined && readTurnFingerprint(item, read) !== recorded) {
        throw new Error('chatgpt_export_thread_changed');
      }
    });

    let start = 0;
    if (tail === undefined) {
      if (!mounted.atStart()) throw new Error('chatgpt_export_thread_incomplete');
    } else {
      const tailIndex = keys.indexOf(tail);
      if (tailIndex < 0) {
        // The scroll skipped past every recorded item, so an unseen one may
        // lie in between. Retry from halfway back to where the tail was mounted.
        if (++gapRetries > MAX_GAP_RETRIES) throw new Error('chatgpt_export_thread_gap');
        view.retryShorterStep();
        continue;
      }
      if (keys.slice(0, tailIndex).some((key) => !fingerprints.has(key))) {
        throw new Error('chatgpt_export_thread_order');
      }
      start = tailIndex + 1;
    }
    gapRetries = 0;

    for (const key of keys.slice(start)) {
      if (fingerprints.has(key)) throw new Error('chatgpt_export_thread_order');
      const captured = await captureItem(context, key);
      messages.push(...captured.messages);
      fingerprints.set(key, captured.fingerprint);
      tail = key;
      options.onProgress?.(fingerprints.size);
    }

    assertActive(options);
    if (!tail) throw new Error('chatgpt_export_thread_incomplete');
    if (!view.advance(tail)) return messages;
  }
}

/**
 * Put the turns ChatGPT would not load in front of the crawled ones. They are
 * the ancestors of the first loaded turn's prompt, so the branch on screen
 * decides them, not the branch the server last saved.
 */
async function prependUnloadedHistory(
  options: ChatGptCrawlOptions,
  loadedFrom: string,
  crawled: ChatGptThreadMessage[],
): Promise<ChatGptThreadMessage[]> {
  const older = await (options.history ?? chatGptHistory).turnsBefore(
    options.expectedUrl ?? location.href,
    loadedFrom,
    options.signal,
  );
  assertActive(options);
  const messages = [...apiTurnMessages(older), ...crawled];
  options.onProgress?.(new Set(messages.map((message) => message.turnKey)).size);
  return messages;
}

/**
 * Crawl the visible ChatGPT thread. Returns its messages in conversation order,
 * or throws when it cannot prove the list complete. The reader's scroll
 * position is restored either way.
 */
export async function crawlChatGptThread(
  provided: ChatGptCrawlOptions,
): Promise<ChatGptThreadMessage[]> {
  const options = captureScope(provided);
  assertActive(options);
  const timing = { ...DEFAULT_CHATGPT_CRAWL_TIMING, ...options.timing };
  const behavior = { ...DEFAULT_CHATGPT_CRAWL_BEHAVIOR, ...options.behavior };
  const root = resolveVisibleConversationRoot(document);
  if (isChatGptThreadGenerating(root)) throw new Error('chatgpt_export_response_still_generating');
  const view = createScrollView(root, behavior);

  const context = { root, view, options, timing };
  let messages: ChatGptThreadMessage[];
  try {
    const loadedFrom = await loadFullHistory(context);
    assertActive(options);
    messages = await walkThread(context, loadedFrom);
    if (loadedFrom) messages = await prependUnloadedHistory(options, loadedFrom, messages);
  } finally {
    // A cancelled read still restores this page, never another account's scroll position.
    await view.restore(() => scopeIsCurrent(options), timing.pollMs);
  }
  // Restoring the position cannot be cancelled; a cancel or route change that
  // arrived meanwhile still wins over the result.
  assertActive(options);
  return messages;
}

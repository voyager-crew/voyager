import { readOwnedMenu } from '@/core/conversation/menu';
import { readMountedMessages } from '@/core/conversation/mounted';
import type {
  ConversationMessage,
  ConversationReader,
  ConversationSnapshot,
} from '@/core/conversation/reader';
import { pageSemanticSelector } from '@/core/selectors';
import { isRendered, queryAll } from '@/core/utils/renderedElements';

import { activeComposer, composerShowsStop, findSendButton } from './composer';
import { readMessageContent } from './content';
import { CHATGPT_CONVERSATION_ID_ATTRIBUTE, readChatGptIdentity } from './identity';
import { ASSISTANT_MESSAGE_SELECTOR, chatgptCollectTurnContainers, legacyBody } from './legacy';
import {
  loggedOutGenerating,
  loggedOutMessages,
  resolveChatGptLoggedOutThread,
  readChatGptThreadKind,
} from './loggedOut';
import { chatgptSite } from './siteData';
import {
  assistantMessageId,
  chatGptTurnRead,
  type TurnRead,
  findReply,
  hasThinkingSignal,
  isChatGptThreadGenerating,
  isCompleteTurnState,
  mountedTurnItems,
  promptOf,
  readTurnKey,
  replyIdOf,
  resolveVisibleConversationRoot,
  turnStateOf,
  TURN_ITEM_SELECTOR,
} from './thread';

const DRAFT_CONVERSATION_PREFIX = 'local-chatgpt:';
/** Draft id to the conversation it became, for the life of the page. */
const settledDrafts = new Map<string, string>();

/**
 * Until a reload, the replies of a chat started on this page keep naming its draft id while the
 * URL names the settled one. Call on page changes, so that each draft is tied to its own chat
 * before the next one opens; a draft not tied yet belongs to no chat.
 */
export function settleDraftReplies(doc: Document = document): void {
  const { conversationId } = readChatGptIdentity(doc);
  if (!conversationId) return;
  const drafts = `[${CHATGPT_CONVERSATION_ID_ATTRIBUTE}^="${DRAFT_CONVERSATION_PREFIX}"]`;
  for (const reply of doc.querySelectorAll(drafts)) {
    const draft = reply.getAttribute(CHATGPT_CONVERSATION_ID_ATTRIBUTE)?.trim() ?? '';
    if (!settledDrafts.has(draft) && isRendered(reply)) settledDrafts.set(draft, conversationId);
  }
}

/** An in-app route can change before the old conversation unmounts. */
function belongsToPage(item: HTMLElement, id: string | null, rendered: typeof isRendered): boolean {
  if (!id) return true;
  const owners = item.querySelectorAll('[' + CHATGPT_CONVERSATION_ID_ATTRIBUTE + ']');
  for (const owner of [item, ...owners]) {
    const declared = owner.getAttribute(CHATGPT_CONVERSATION_ID_ATTRIBUTE)?.trim();
    if (
      declared &&
      declared !== id &&
      owner.closest(TURN_ITEM_SELECTOR) === item &&
      rendered(owner) &&
      settledDrafts.get(declared) !== id
    )
      return false;
  }
  return true;
}

/** Each mounted item is one exchange. Never pair an orphan with a different item's prompt. */
function readItems(items: readonly HTMLElement[], read: TurnRead): ConversationMessage[] {
  const messages: ConversationMessage[] = [];
  for (const item of items) {
    const key = readTurnKey(item);
    const prompt = promptOf(item, read);
    const reply = findReply(item, read);
    if (prompt) messages.push({ role: 'user', host: prompt, key });
    if (reply)
      messages.push({
        role: 'assistant',
        host: reply,
        prompt,
        key: replyIdOf(reply) ?? assistantMessageId(key),
      });
  }
  return messages;
}

/** Retained shells are part of the sequence. An unmounted shell breaks a possible adjacent pair. */
function readRetained(root: HTMLElement, rendered: typeof isRendered): ConversationMessage[] {
  const turns = chatgptCollectTurnContainers(root, rendered);
  if (!turns.length) {
    return readMountedMessages({
      root,
      user:
        pageSemanticSelector(chatgptSite, 'userTurn', root.ownerDocument) ??
        chatgptSite.selectors.userTurn,
      assistant: [
        pageSemanticSelector(chatgptSite, 'assistantTurn', root.ownerDocument) ??
          chatgptSite.selectors.assistantTurn,
        ASSISTANT_MESSAGE_SELECTOR,
      ].join(','),
      readKey: (host) => host.getAttribute('data-message-id')?.trim() || replyIdOf(host),
      rendered,
    });
  }
  const messages: ConversationMessage[] = [];
  let prompt: HTMLElement | null = null;
  for (const turn of turns) {
    const host = legacyBody(turn, rendered);
    if (!host || !rendered(host)) {
      prompt = null;
    } else if (turn.role === 'user') {
      messages.push({ role: 'user', host, key: turn.id });
      prompt = host;
    } else if (turn.role === 'assistant') {
      messages.push({ role: 'assistant', host, key: turn.id, prompt });
      prompt = null;
    }
  }
  return messages;
}

function readPublicThread(thread: HTMLElement): ConversationMessage[] {
  const messages: ConversationMessage[] = [];
  let prompt: HTMLElement | null = null;
  for (const message of loggedOutMessages(thread)) {
    const host = message.body ?? message.host;
    if (message.role === 'user') {
      messages.push({ role: 'user', host, key: message.key });
      prompt = host;
    } else {
      messages.push({ role: 'assistant', host, prompt, key: message.key });
      prompt = null;
    }
  }
  return messages;
}

function generating(root: HTMLElement, latest?: HTMLElement): boolean {
  if (isChatGptThreadGenerating(root)) return true;
  if (latest) {
    const state = turnStateOf(latest);
    if ((state !== null && !isCompleteTurnState(state)) || hasThinkingSignal(latest)) return true;
  }
  const field = activeComposer(root.ownerDocument);
  return !!field && composerShowsStop(field);
}

function snapshot(doc: Document): ConversationSnapshot {
  const identity = readChatGptIdentity(doc);
  const read = chatGptTurnRead(doc);
  const root = resolveVisibleConversationRoot(doc, read.rendered);
  if (!root) return { identity, root: null, messages: [], generating: false };
  const mounted = mountedTurnItems(root, read.rendered);
  if (mounted.length) {
    const items = mounted.filter((item) =>
      belongsToPage(item, identity.conversationId, read.rendered),
    );
    return {
      identity,
      root,
      messages: readItems(items, read),
      generating: generating(root, items.at(-1)),
    };
  }
  const thread = resolveChatGptLoggedOutThread(doc);
  if (thread && readChatGptThreadKind(doc) === 'loggedOut') {
    return {
      identity,
      root: thread,
      messages: readPublicThread(thread),
      generating: loggedOutGenerating(thread) || generating(root),
    };
  }
  return {
    identity,
    root,
    messages: readRetained(root, read.rendered),
    generating: generating(root),
  };
}

export function createChatGptConversationReader(doc: Document = document): ConversationReader {
  return {
    siteId: 'chatgpt',
    identity: () => readChatGptIdentity(doc),
    read: () => snapshot(doc),
    content: readMessageContent,
    composer: () => activeComposer(doc),
    sendButton() {
      const field = activeComposer(doc);
      return field ? findSendButton(field, null) : null;
    },
    sidebar() {
      const selector = pageSemanticSelector(chatgptSite, 'sidebar', doc);
      return selector ? (queryAll<HTMLElement>(doc, selector).find(isRendered) ?? null) : null;
    },
    menu: (trigger) => (trigger.ownerDocument === doc ? readOwnedMenu(trigger) : null),
  };
}

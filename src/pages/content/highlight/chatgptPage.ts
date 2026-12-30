import {
  chatGptAccountKey,
  chatGptHighlightScope,
  readChatGptAccountIds,
  watchChatGptAccount,
} from '@/core/chatgpt/accountScope';
import { settledConversationId } from '@/core/chatgpt/identity';
import { createChatGptConversationReader, settleDraftReplies } from '@/core/chatgpt/reader';
import { resolveChatgptReplyBody } from '@/core/chatgpt/replyContent';
import { chatgptPageData } from '@/core/chatgpt/siteData';
import { REPLY_ID_ATTRIBUTE, TURN_VERSION_ATTRIBUTES, replyIdOf } from '@/core/chatgpt/thread';
import { chatGptHighlightConversationId } from '@/core/types/highlight';
import { togglesVisibility } from '@/core/utils/renderedElements';

import type { PageIdentity } from '../selectionToolbar/pageIdentity';
import type { HighlightPage, HighlightTurnDom, HighlightTurns } from './page';

const VISIBILITY_ATTRIBUTES = ['style', 'hidden', 'aria-hidden'];
const PAGE_TITLE = /^chatgpt$/i;

/** The replies on screen, by the message id ChatGPT gives each one. */
function collect(): HighlightTurnDom[] {
  const { identity, messages, generating } = createChatGptConversationReader(document).read();
  if (!identity.conversationId) return [];
  const latest = messages.at(-1);
  return messages.flatMap((message) => {
    if (message.role !== 'assistant') return [];
    const { host, prompt } = message;
    const turnId = replyIdOf(host);
    if (!turnId) return [];
    const body = resolveChatgptReplyBody(host);
    return [
      {
        turnId,
        userElement: prompt ?? host,
        assistantHost: host,
        assistantRoot: body,
        assistantRoots: body === host ? [host] : [body, host],
        streaming: generating && message === latest,
      },
    ];
  });
}

export const chatGptHighlightTurns: HighlightTurns = {
  collect,
  find: (turnId) => collect().find((turn) => turn.turnId === turnId) ?? null,
  // Message ids are the service's own: there is no positional form or older alias.
  resolveStoredId: (turnId) => turnId || null,
  resolveMountedId: (turnId) => turnId || null,
  mountedIds() {
    const ids = new Set<string>();
    for (const attribute of TURN_VERSION_ATTRIBUTES) {
      for (const element of document.querySelectorAll(`[${attribute}]`)) {
        for (const id of element.getAttribute(attribute)?.split(/\s+/) ?? []) if (id) ids.add(id);
      }
    }
    return ids;
  },
};

// Query parameters pick a model or a view, never another chat.
const routeKey = (): string => location.pathname;

function identity(): PageIdentity {
  return {
    href: location.href,
    origin: location.origin,
    pathname: location.pathname,
    routeKey: routeKey(),
    routeUserId: null,
    email: null,
    accountIds: readChatGptAccountIds(),
  };
}

export const chatGptHighlightPage: HighlightPage = {
  platform: 'chatgpt',
  turns: chatGptHighlightTurns,
  timelineMarkers: false,
  showsFailures: true,
  observedAttributes: [
    REPLY_ID_ATTRIBUTE,
    chatgptPageData.turnStateAttribute,
    ...VISIBILITY_ATTRIBUTES,
  ],
  replacesReply: ({ type, attributeName, oldValue, target }) =>
    type === 'attributes' &&
    attributeName === REPLY_ID_ATTRIBUTE &&
    !!oldValue &&
    (target as Element).getAttribute(REPLY_ID_ATTRIBUTE) !== oldValue,
  onPageChange: () => settleDraftReplies(),
  // ChatGPT keeps earlier chats hidden, so showing one again may change no node at all.
  isRelevant: (record) =>
    record.type !== 'attributes' ||
    !VISIBILITY_ATTRIBUTES.includes(record.attributeName ?? '') ||
    togglesVisibility(record),
  routeKey,
  identity,
  conversationId() {
    const id = settledConversationId();
    return id ? chatGptHighlightConversationId(id) : '';
  },
  selectionContext(range) {
    const id = settledConversationId();
    if (!id || range.collapsed) return null;
    const holds = (root: HTMLElement): boolean =>
      root.contains(range.startContainer) && root.contains(range.endContainer);
    const turn = collect().find(({ assistantHost }) => holds(assistantHost));
    // A reply still being written can change under the quote, which would then never be found.
    if (!turn || turn.streaming) return null;
    const title = document.title.replace(/\s*[-|–]\s*ChatGPT\s*$/i, '').trim();
    return {
      ...turn,
      assistantRoot: turn.assistantRoots.find(holds) ?? turn.assistantHost,
      conversationId: chatGptHighlightConversationId(id),
      conversationUrl: `${location.origin}${location.pathname}`,
      ...(title && !PAGE_TITLE.test(title) ? { conversationTitle: title } : {}),
    };
  },
  async resolveScope({ accountIds }) {
    if (!accountIds) return null;
    return chatGptHighlightScope(await chatGptAccountKey(accountIds));
  },
  watchAccount: watchChatGptAccount,
};

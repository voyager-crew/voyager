import type { ConversationIdentity } from '@/core/conversation/reader';

import { readChatGptAccountKey } from './account';
import { chatgptSite } from './siteData';

export {
  CHATGPT_CONVERSATION_ID_ATTRIBUTE,
  CHATGPT_ACCOUNT_ID_ATTRIBUTES,
  readChatGptAccountKey,
  routeAccount,
} from './account';

const SIGNED_IN_ROUTE = new RegExp(chatgptSite.conversationIdPattern);
const LOGGED_OUT_ROUTE = /^(?:\/u\/[^/]+)?(?:\/g\/[^/]+)?\/uc\/([^/?#]+)/;
const SETTLED_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** The signed-in route, including the provisional local id observed by completion notifications. */
export function readConversationId(pathname: string = location.pathname): string | null {
  return SIGNED_IN_ROUTE.exec(pathname)?.[1] ?? null;
}

/** Bridge operations address only ids assigned by the service, never drafts or public /uc/ pages. */
export function settledConversationId(pathname: string = location.pathname): string | null {
  const id = readConversationId(pathname);
  return id && SETTLED_ID.test(id) ? id : null;
}

export function loggedOutConversationId(pathname: string): string | null {
  return LOGGED_OUT_ROUTE.exec(pathname)?.[1] ?? null;
}

/** Export keeps the same route ids for both signed-in and public conversations. */
export function chatgptRouteId(pathname: string = location.pathname): string | null {
  return readConversationId(pathname) ?? loggedOutConversationId(pathname);
}

export function readChatGptIdentity(doc: Document): ConversationIdentity {
  const path = doc.location?.pathname ?? '';
  const publicId = loggedOutConversationId(path);
  return {
    siteId: 'chatgpt',
    conversationId: publicId ?? settledConversationId(path),
    accountKey: publicId ? null : readChatGptAccountKey(doc),
  };
}

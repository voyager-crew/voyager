import { readChatGptAccountKey } from '@/core/chatgpt/account';
import { readGeminiAccount } from '@/core/gemini/conversationIdentity';

import { readAiStudioAccountKey } from './aistudio/account';

export function conversationAccount(siteId: string, doc: Document): string | null {
  switch (siteId) {
    case 'gemini': {
      // The URL already scopes the slot. Late account proof on the same route is hydration.
      const account = readGeminiAccount(doc);
      return account.verified ? account.hash : null;
    }
    case 'chatgpt':
      return readChatGptAccountKey(doc);
    case 'aistudio':
      return readAiStudioAccountKey(doc);
    default:
      return null;
  }
}

/**
 * An operation stays on its original route. Gemini can render the account
 * control after the first turn. Accept that first proof once, then pin it.
 * A mismatch retires the operation even if the user navigates back.
 */
export function captureConversationScope(siteId: string, doc: Document): () => boolean {
  const route = doc.location.href.split('#')[0];
  let account = conversationAccount(siteId, doc);
  let retired = false;
  return () => {
    if (retired || route !== doc.location.href.split('#')[0]) {
      retired = true;
      return false;
    }
    const current = conversationAccount(siteId, doc);
    if (siteId === 'gemini' && account === null) account = current;
    retired = current !== account;
    return !retired;
  };
}

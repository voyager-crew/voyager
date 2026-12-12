import { readAccountAttributes } from '../conversation/account';
import { hashString53 } from '../utils/hash';

export const CHATGPT_CONVERSATION_ID_ATTRIBUTE = 'data-chatgpt-selection-conversation-id';
export const CHATGPT_ACCOUNT_ID_ATTRIBUTES = [
  'data-theme-user-id',
  'data-theme-account-id',
] as const;

/** Page-scoped, opaque identity. The timeline keeps its canonical SHA-256 format for persistence. */
export function readChatGptAccountKey(doc: Document = document): string | null {
  const account = readAccountAttributes(doc, CHATGPT_ACCOUNT_ID_ATTRIBUTES);
  return account ? 'chatgpt:' + hashString53(JSON.stringify(account)) : null;
}

/** The slot is navigation scope only. A slot can be reused after sign-out. */
export function routeAccount(pathname: string): string | null {
  return /^\/u\/([^/]+)(?:\/|$)/.exec(pathname)?.[1] ?? null;
}

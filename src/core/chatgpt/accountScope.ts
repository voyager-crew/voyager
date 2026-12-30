import { readAccountAttributes } from '../conversation/account';
import { hashValue } from '../utils/canonicalHash';
import { CHATGPT_ACCOUNT_ID_ATTRIBUTES } from './account';

const HOSTS: ReadonlySet<string> = new Set(['chatgpt.com', 'chat.openai.com']);
const ACCOUNT_KEY = /^chatgpt:[a-f0-9]{64}$/;

export function isChatGptUrl(value: string | undefined): boolean {
  try {
    const url = new URL(value ?? '');
    return url.protocol === 'https:' && HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/** The page's anonymous user and workspace ids, or null unless it states both. */
export function readChatGptAccountIds(doc: Document = document): readonly string[] | null {
  return readAccountAttributes(doc, CHATGPT_ACCOUNT_ID_ATTRIBUTES);
}

/** The stored account key, equal to the one ChatGPT stars carry. */
export async function chatGptAccountKey(ids: readonly string[]): Promise<string> {
  return `chatgpt:${await hashValue(ids)}`;
}

export function isChatGptAccountKey(value: unknown): value is string {
  return typeof value === 'string' && ACCOUNT_KEY.test(value);
}

/** The scope one account's highlights are stored under. ChatGPT has no numbered or routed accounts. */
export function chatGptHighlightScope(accountKey: string) {
  return { platform: 'chatgpt', accountKey, accountId: 0, routeUserId: null } as const;
}

/** Calls back when the page names another account or workspace, or stops naming one. */
export function watchChatGptAccount(
  onChange: () => void,
  root: HTMLElement = document.documentElement,
): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(root, {
    attributes: true,
    attributeFilter: [...CHATGPT_ACCOUNT_ID_ATTRIBUTES],
  });
  return () => observer.disconnect();
}

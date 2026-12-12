import {
  detectAccountContextFromDocument,
  extractRouteUserIdFromUrl,
} from '@/core/services/AccountIsolationService';
import { extractConversationIdFromUrl } from '@/core/utils/conversationIdentity';
import { hashString53 } from '@/core/utils/hash';

const CONVERSATION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const APP_IGNORED_SEGMENTS = new Set(['download', 'new']);

/** Extract the conversation or notebook id from a Gemini URL pathname. */
export function readGeminiConversationId(pathname: string = location.pathname): string | null {
  const conversation = extractConversationIdFromUrl(pathname);
  if (conversation && CONVERSATION_ID_RE.test(conversation)) {
    return /\/app\//.test(pathname) && APP_IGNORED_SEGMENTS.has(conversation) ? null : conversation;
  }
  const notebook = /^\/(?:u\/\d+\/)?notebook\/([^/?#]+)/.exec(pathname)?.[1];
  return notebook && CONVERSATION_ID_RE.test(notebook) ? notebook : null;
}

/** Only use DOM evidence for the current account slot. Feature-specific prefixes stay with storage. */
export function readGeminiAccount(doc: Document, url = doc.location?.href ?? '') {
  const slot = extractRouteUserIdFromUrl(url);
  const email =
    doc.location?.hostname === 'gemini.google.com' &&
    slot === extractRouteUserIdFromUrl(doc.location.href)
      ? detectAccountContextFromDocument(url, doc).email
      : null;
  const identity = email ? 'email:' + email : slot ? 'route:' + slot : null;
  return { slot, verified: !!email, hash: identity ? hashString53(identity) : null };
}

export function readGeminiAccountHash(doc: Document, url?: string): string | null {
  return readGeminiAccount(doc, url).hash;
}

const ACCOUNT_EVIDENCE = '[data-email], [aria-label*="@"]';

function containsAccount(node: Node): boolean {
  return (
    node instanceof Element &&
    (node.matches(ACCOUNT_EVIDENCE) ||
      (!!node.firstElementChild && !!node.querySelector(ACCOUNT_EVIDENCE)))
  );
}

/** Only invalidate on possible account changes. AccountIsolationService still proves ownership. */
export function geminiAccountMutation(record: MutationRecord): boolean {
  if (record.type === 'childList') {
    for (const node of record.addedNodes) if (containsAccount(node)) return true;
    for (const node of record.removedNodes) if (containsAccount(node)) return true;
    return false;
  }
  const target = record.target;
  if (record.type !== 'attributes' || !(target instanceof Element)) return false;
  if (record.attributeName === 'data-email') return true;
  if (record.attributeName === 'aria-label')
    return target.matches(ACCOUNT_EVIDENCE) || record.oldValue?.includes('@') === true;
  // Never scan the page in response to a body theme or layout class.
  return (
    target !== target.ownerDocument.body &&
    target !== target.ownerDocument.documentElement &&
    containsAccount(target)
  );
}

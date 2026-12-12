import { readGeminiAccount } from '@/core/gemini/conversationIdentity';
import { buildConversationIdFromUrl } from '@/core/utils/conversationIdentity';
import { hashString } from '@/core/utils/hash';

let timestampDraftTabId: string | null = null;

function getTimestampDraftTabId(): string {
  if (timestampDraftTabId) return timestampDraftTabId;

  try {
    const randomUUID = globalThis.crypto?.randomUUID?.();
    if (randomUUID) {
      timestampDraftTabId = randomUUID;
      return timestampDraftTabId;
    }
  } catch {}

  timestampDraftTabId = hashString(
    `${Date.now()}|${Math.random()}|${globalThis.location?.href ?? ''}`,
  );
  return timestampDraftTabId;
}

// Resolve once at the start of a read, outside the per-turn loop. Keep the
// original unscoped namespace when the page exposes neither a slot nor an account.
export function timestampAccount(url = location.href) {
  const { slot, verified, hash } = readGeminiAccount(document, url);
  return { slot, verified, suffix: hash ? ':acct:' + hash : '' };
}

export function timestampAccountSuffix(url = location.href): string {
  return timestampAccount(url).suffix;
}

export function buildTimestampConversationId(
  url: string,
  suffix = timestampAccountSuffix(url),
): string {
  const conversationId = buildConversationIdFromUrl(url);
  const key = conversationId.startsWith('gemini:conv:')
    ? conversationId
    : `${conversationId}:tab:${getTimestampDraftTabId()}`;
  return key + suffix;
}

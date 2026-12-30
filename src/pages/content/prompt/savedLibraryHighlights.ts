/** The current page account's highlights for the Saved Library view, read and removed through the background. */
import browser from 'webextension-polyfill';

import {
  chatGptAccountKey,
  chatGptHighlightScope,
  readChatGptAccountIds,
} from '@/core/chatgpt/accountScope';
import {
  accountIsolationService,
  detectAccountContextFromDocument,
} from '@/core/services/AccountIsolationService';
import { logger } from '@/core/services/LoggerService';
import type {
  HighlightAccountScope,
  HighlightPlatform,
  HighlightRecordV1,
} from '@/core/types/highlight';
import type { SavedLibraryItem } from '@/features/savedLibrary/model';

export async function resolveCurrentHighlightScope(
  platform: HighlightPlatform,
): Promise<HighlightAccountScope | null> {
  if (platform === 'chatgpt') {
    const ids = readChatGptAccountIds();
    return ids && chatGptHighlightScope(await chatGptAccountKey(ids));
  }
  const context = detectAccountContextFromDocument(window.location.href, document);
  const resolved = await accountIsolationService.resolveAccountScope({
    pageUrl: window.location.href,
    routeUserId: context.routeUserId,
    email: context.email,
  });
  return {
    platform,
    accountKey: resolved.accountKey,
    accountId: resolved.accountId,
    routeUserId: resolved.routeUserId,
  };
}

export async function loadCurrentAccountHighlightRecords(
  platform: HighlightPlatform,
): Promise<HighlightRecordV1[]> {
  try {
    const scope = await resolveCurrentHighlightScope(platform);
    if (!scope) return [];
    const response = (await browser.runtime.sendMessage({
      type: 'gv.highlight.list',
      payload: { scope, includeDeleted: false },
    })) as { ok?: boolean; records?: HighlightRecordV1[]; error?: string } | undefined;
    if (!response?.ok) throw new Error(response?.error || 'Failed to load highlights');
    return Array.isArray(response.records) ? response.records : [];
  } catch (error) {
    logger.warn('[PromptManager] Failed to load highlights', { error: String(error) });
    throw error;
  }
}

export async function removeStoredHighlight(
  item: SavedLibraryItem,
  platform: HighlightPlatform,
): Promise<boolean> {
  if (item.kind !== 'highlight' || !item.accountHash || !item.platform) return false;
  try {
    const scope = await resolveCurrentHighlightScope(platform);
    if (!scope) return false;
    const response = (await browser.runtime.sendMessage({
      type: 'gv.highlight.delete',
      payload: {
        scope,
        conversationId: item.conversationId,
        id: item.id,
      },
    })) as { ok?: boolean } | undefined;
    return response?.ok === true;
  } catch (error) {
    logger.warn('[PromptManager] Failed to remove highlight', { error: String(error) });
    return false;
  }
}

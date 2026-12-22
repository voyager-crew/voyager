import { readGeminiActiveSidebarTitle } from '@/core/gemini/sidebarTitles';
import { GEMINI_REACT_EXCHANGE_OWNER } from '@/core/gemini/turnOwners';
import {
  accountIsolationService,
  detectAccountContextFromDocument,
} from '@/core/services/AccountIsolationService';
import { StorageKeys } from '@/core/types/common';
import {
  getLegacyTimelineCollapsedStorageKey,
  getLegacyTimelineLevelsStorageKey,
} from '@/core/types/timelineHierarchy';
import {
  buildConversationIdFromUrl,
  extractConversationIdFromUrl,
} from '@/core/utils/conversationIdentity';
import type { TimelineStoragePolicy } from '@/features/timeline/TimelineStoragePolicy';
import { timelineSettingsPrefix } from '@/features/timeline/timelineSettings';
import type { TimelineMarker } from '@/features/timeline/types';

import { getLegacyTurnIndex, readServerTurnId } from '../fork/turnId';
import {
  type HistoryTimestampStore,
  historyTimestampStore as sharedHistoryTimestampStore,
} from '../timestamp/historyTimestamps';

export function createGeminiTimelineStoragePolicy(
  url = window.location.href,
  historyTimestampStore: Pick<
    HistoryTimestampStore,
    'getTurnIdAliases' | 'resolveCanonicalTurnId'
  > = sharedHistoryTimestampStore,
): TimelineStoragePolicy {
  const conversationId = buildConversationIdFromUrl(url);
  const nativeConversationId = extractConversationIdFromUrl(url);
  const { pathname, search } = new URL(url);
  const showsConversation = () => location.pathname + location.search === pathname + search;
  const resolveAccountScope = async () => {
    // Gemini may render or update its account header after the adapter mounts.
    const context = detectAccountContextFromDocument(url, document);
    if (!context.routeUserId && !context.email) return null;
    return accountIsolationService.resolveAccountScope({
      pageUrl: url,
      routeUserId: context.routeUserId,
      email: context.email,
    });
  };
  return {
    conversationId,
    url,
    settingsPrefix: timelineSettingsPrefix('gemini'),
    stars: {
      matchLegacyConversations: true,
      canRepairEmptyText: (marker) =>
        !!nativeConversationId && readServerTurnId(marker.element) === marker.id,
      resolveAccount: async () => (await resolveAccountScope())?.accountKey,
      showsConversation,
    },
    hierarchy: {
      extensionKey: StorageKeys.TIMELINE_HIERARCHY,
      legacyLevelsKey: conversationId ? getLegacyTimelineLevelsStorageKey(conversationId) : null,
      legacyCollapsedKey: conversationId
        ? getLegacyTimelineCollapsedStorageKey(conversationId)
        : null,
      adoptUnscopedHierarchy: true,
      accountAttributes: [],
      resolveAccountScope,
      // The old rail rescans the next chat's turns until the route debounce rebuilds it (index.ts).
      isCurrent: showsConversation,
    },
    // A mounted u-N is an unverified window position even when stored u-N has a history alias.
    resolveMountedTurnId: (id) => (getLegacyTurnIndex(id) === null ? id : null),
    resolveStoredTurnId: (id) =>
      nativeConversationId
        ? historyTimestampStore.resolveCanonicalTurnId(nativeConversationId, id)
        : getLegacyTurnIndex(id) === null
          ? id
          : null,
    getStoredTurnIdAliases: (id) => {
      // A mounted positional fallback is not evidence of its full-conversation identity.
      if (getLegacyTurnIndex(id) !== null) return [];
      if (!nativeConversationId) return [id];
      const aliases = historyTimestampStore.getTurnIdAliases(nativeConversationId, id);
      return aliases.length > 0 ? aliases : [id];
    },
    // Streaming keeps postponing the rail's rescan, and React can give a prompt node to another
    // turn meanwhile, so a mounted React turn must still prove the id its dot holds.
    canEdit: (marker, id) =>
      getLegacyTurnIndex(id) === null &&
      !(
        marker?.element.isConnected &&
        marker.element.closest(GEMINI_REACT_EXCHANGE_OWNER) &&
        readServerTurnId(marker.element) !== id
      ),
    // A star press finishes on the conversation that owned its marker, even after navigation.
    isCurrent: () => true,
    getConversationTitle: (markers) => getConversationTitle(url, markers),
  };
}

function getConversationTitle(url: string, markers: readonly TimelineMarker[]): string {
  const selected = document
    .querySelector('.gv-folder-conversation-selected .gv-conversation-title')
    ?.textContent?.trim();
  if (selected) return selected;
  const title = document.querySelector('title')?.textContent?.trim();
  if (
    title &&
    !['Gemini', 'Google Gemini', 'Google AI Studio'].includes(title) &&
    !title.startsWith('Gemini -') &&
    !title.startsWith('Google AI Studio -')
  )
    return title;
  const sidebarTitle = readGeminiActiveSidebarTitle(
    'active',
    (text) => text.length > 0 && text !== 'New chat',
  );
  if (sidebarTitle) return sidebarTitle;
  const summary = markers[0]?.summary;
  if (summary) return summary.length > 50 ? `${summary.slice(0, 50)}...` : summary;
  const id = new URL(url).pathname.match(/\/app\/([a-zA-Z0-9_-]+)/)?.[1];
  return id ? `Conversation ${id.slice(0, 8)}...` : 'Untitled Conversation';
}

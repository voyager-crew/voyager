/**
 * "Add current conversation" in a Gemini folder's menu. It reads the open
 * chat from the page route and title alone, so it files a chat where Voyager
 * cannot read Gemini's sidebar, such as the floating fallback (#1135). The
 * record is the one the top-bar ⋮ "Move to folder" stores.
 */
import type { FolderCommands } from '@/features/folder/commands/folderCommands';
import { isSameConversation } from '@/features/folder/model/folderConversationIdentity';
import { ownBucket } from '@/features/folder/model/folderData';
import type { ConversationSeed } from '@/features/folder/owner/folderOps';
import { getTranslationSyncUnsafe as t } from '@/utils/i18n';

import type { FolderFeedback } from './FolderFeedback';
import type { AddCurrentState, TreeActions } from './floatingTree/shared';
import { buildConversationUrlFromId } from './nativeConversationIds';
import { extractConversationInfoFromPage } from './nativeConversationTitles';
import type { GeminiFolderReads } from './session/geminiFolderSession';

/**
 * The open conversation as a folder seed, or null off a conversation route.
 * The URL keeps a Gem route and, unless hard isolation is on, the `/u/<n>/`
 * account, as a sidebar row's URL does.
 */
export function readCurrentConversation(accountIsolationEnabled: boolean): ConversationSeed | null {
  const page = extractConversationInfoFromPage();
  if (!page) return null;
  const gemId = window.location.pathname.match(/\/gem\/([^/]+)\//)?.[1];
  return {
    conversationId: page.id,
    title: page.title,
    url: buildConversationUrlFromId(page.id, accountIsolationEnabled),
    ...(gemId ? { isGem: true, gemId } : {}),
  };
}

type AddCurrentOptions = {
  store: GeminiFolderReads;
  commands: FolderCommands;
  feedback: Pick<FolderFeedback, 'showNotification'>;
};

/** Whether `folderId` already holds the conversation `conversationId` names. */
function isFiledIn(store: GeminiFolderReads, folderId: string, conversationId: string): boolean {
  return (
    ownBucket(store.data.folderContents, folderId)?.some((conversation) =>
      isSameConversation(conversationId, conversation),
    ) ?? false
  );
}

/**
 * The folder menu's add-current item, offered only while a conversation is
 * open, and shown done on a folder that already holds it.
 */
export function addCurrentConversationActions({
  store,
  commands,
  feedback,
}: AddCurrentOptions): Pick<
  TreeActions,
  'onAddCurrentConversation' | 'addCurrentConversationState'
> {
  return {
    addCurrentConversationState: (folderId): AddCurrentState => {
      const seed = readCurrentConversation(store.accountIsolationEnabled);
      if (!seed) return 'unavailable';
      return isFiledIn(store, folderId, seed.conversationId) ? 'already' : 'add';
    },
    onAddCurrentConversation: (folderId) => {
      const seed = readCurrentConversation(store.accountIsolationEnabled);
      if (!seed) {
        feedback.showNotification(t('siteFoldersNoConversation'), 'info');
        return;
      }
      if (!store.canEdit) return;
      // The store saves a repeat add without change, so the folder is checked first.
      if (isFiledIn(store, folderId, seed.conversationId)) {
        feedback.showNotification(t('chatgptFoldersAlreadyFiled'), 'info');
        return;
      }
      const activation = store.activation;
      void commands
        .run({ kind: 'addConversations', target: folderId, seeds: [seed], via: 'native-menu' })
        .then((outcome) => {
          // Another account's folders show now; the notice would name the wrong ones.
          if (activation !== store.activation) return;
          switch (outcome.kind) {
            case 'saved':
            case 'unconfirmed':
              feedback.showNotification(t('chatgptFoldersAdded'), 'success');
              return;
            case 'unchanged':
              feedback.showNotification(t('chatgptFoldersAlreadyFiled'), 'info');
              return;
            case 'rejected':
            case 'interrupted':
              feedback.showNotification(t(outcome.messageKey), 'error');
              return;
            case 'failed':
            case 'expired':
              return;
            default: {
              const _exhaustive: never = outcome;
              return _exhaustive;
            }
          }
        });
    },
  };
}

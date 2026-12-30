import { askConfirm } from '@/core/ui/confirm';
import type { TranslationKey } from '@/utils/translations';

import { readChatGptTabAccount } from './chatGptAccount';
import { type SavedLibraryItem, buildSavedLibraryItemUrl } from './model';
import { formatSavedLibraryAccount } from './presentation';
import { ALL_FILTER, getSavedLibraryView } from './viewModel';

/** An unavailable content script must never block opening a saved conversation. */
function readChatGptJumpAccount(): Promise<string | null> {
  return readChatGptTabAccount(async () => {
    const tabs = await chrome.tabs.query({ url: 'https://chatgpt.com/*' });
    return tabs.find((candidate) => {
      if (typeof candidate.id !== 'number' || !candidate.url) return false;
      try {
        return new URL(candidate.url).origin === 'https://chatgpt.com';
      } catch {
        return false;
      }
    })?.id;
  });
}

/** Shared by the popup and Library; account switching remains a manual ChatGPT action. */
export async function confirmSavedLibraryOpen(
  item: SavedLibraryItem,
  items: readonly SavedLibraryItem[],
  t: (key: TranslationKey) => string,
  signal?: AbortSignal,
): Promise<boolean> {
  const target = new URL(buildSavedLibraryItemUrl(item));
  if (signal?.aborted) return false;
  // A ChatGPT highlight's stored account is the same key a star carries.
  const owner = item.kind === 'starred' ? item.account : item.accountHash;
  if (target.hostname !== 'chatgpt.com' || !owner) return true;
  const account = await readChatGptJumpAccount();
  if (signal?.aborted) return false;
  if (!account || account === owner) return true;
  const view = getSavedLibraryView(items, {
    kind: ALL_FILTER,
    query: '',
    site: ALL_FILTER,
    account: ALL_FILTER,
  });
  const group = view.groups.find((candidate) => candidate.items.includes(item));
  const label = formatSavedLibraryAccount(t, group?.accountNumber ?? 0);
  const answer = await askConfirm({
    message: t('savedLibraryChatGptSwitchAccount').replace('{account}', label),
    tone: 'neutral',
    cancelLabel: t('pm_cancel'),
    choices: [{ id: 'open', label: t('savedLibraryOpenAnyway') }],
    signal,
  });
  return answer === 'open' && !signal?.aborted;
}

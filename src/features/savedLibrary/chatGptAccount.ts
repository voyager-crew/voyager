import { isChatGptAccountKey } from '@/core/chatgpt/accountScope';

import {
  CHATGPT_JUMP_ACCOUNT_MESSAGE,
  CHATGPT_JUMP_ACCOUNT_TIMEOUT_MS,
} from './chatGptJumpMessages';

/** The account key a ChatGPT tab is signed in to, or null when its page cannot say in time. */
export async function readChatGptTabAccount(
  findTab: () => Promise<number | undefined>,
): Promise<string | null> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        const tabId = await findTab();
        if (tabId === undefined) return null;
        const response: unknown = await chrome.tabs.sendMessage(tabId, {
          type: CHATGPT_JUMP_ACCOUNT_MESSAGE,
        });
        return response &&
          typeof response === 'object' &&
          'ok' in response &&
          response.ok === true &&
          'account' in response &&
          isChatGptAccountKey(response.account)
          ? response.account
          : null;
      })(),
      new Promise<null>((resolve) => {
        timeout = setTimeout(() => resolve(null), CHATGPT_JUMP_ACCOUNT_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

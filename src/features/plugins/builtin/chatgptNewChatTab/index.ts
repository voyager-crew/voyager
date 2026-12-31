import { routeAccount } from '@/core/chatgpt/account';
import { chatgptActionSelector } from '@/core/chatgpt/actions';
import { isUserEvent } from '@/core/utils/userEvent';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';

const MIDDLE_BUTTON = 1;

/** ChatGPT's New chat is a plain button, so the browser has no link to open. Real links stay native. */
function isMiddleClickOnNewChat(event: MouseEvent): boolean {
  if (event.button !== MIDDLE_BUTTON || !isUserEvent(event)) return false;
  if (!(event.target instanceof Element)) return false;
  const control = event.target.closest(chatgptActionSelector('actions.newChat'));
  return control instanceof HTMLButtonElement && !control.disabled;
}

/** Where the sidebar button itself goes, also from a custom GPT: the account's home page. */
function newChatUrl(): string {
  const account = routeAccount(location.pathname);
  return `${location.origin}${account ? `/u/${account}` : ''}/`;
}

export function activateChatGptNewChatTab(scope: PluginScope): void {
  scope.on(
    document,
    'mousedown',
    (event) => {
      // Otherwise Windows starts autoscroll.
      if (isMiddleClickOnNewChat(event)) event.preventDefault();
    },
    { capture: true },
  );
  scope.on(
    document,
    'auxclick',
    (event) => {
      if (!isMiddleClickOnNewChat(event)) return;
      event.preventDefault();
      window.open(newChatUrl(), '_blank', 'noopener');
    },
    { capture: true },
  );
}

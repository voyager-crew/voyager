import { renderedCheck, isRendered, isRenderedNode } from '@/core/utils/renderedElements';

import {
  chatgptLoggedOutThreadSelector,
  chatgptLoggedOutAssistantSelector,
  chatgptStreamingSelector,
} from './exportLocators';
import { chatgptRouteId } from './identity';
import { chatgptExportData } from './siteData';
import { chatgptTurnSelector } from './turnSelector';

/**
 * ChatGPT's logged-out conversation page (`/uc/<id>`). It is served to anyone
 * without an account, at desktop widths as well as on phones; logged-in
 * ChatGPT on a phone keeps the desktop thread (`/c/<id>`, `[data-turn-key]`).
 */
export const LOGGED_OUT_MESSAGE_SELECTOR = chatgptExportData['export.loggedOutMessages'];

/** A desktop turn ChatGPT has rendered: the virtual list's items or the earlier DOM's containers. */
export const DESKTOP_TURN_SELECTOR = chatgptExportData['export.desktopTurns'].join(', ');

/** Keep page detection independent of the reader's Library and export services. */
export function resolveChatGptLoggedOutThread(doc: Document = document): HTMLElement | null {
  return (
    Array.from(doc.querySelectorAll<HTMLElement>(chatgptLoggedOutThreadSelector(doc))).find(
      isRendered,
    ) ?? null
  );
}

export type ChatGptThreadKind = 'desktop' | 'loggedOut';

/**
 * Which thread the page shows, or null while neither has rendered a message
 * (an empty logged-out wrapper still mounting its messages, say). A desktop
 * turn wins: its reader also crawls the virtual list's unmounted history,
 * which the logged-out reader would never see.
 */
export function readChatGptThreadKind(doc: Document = document): ChatGptThreadKind | null {
  if (Array.from(doc.querySelectorAll(DESKTOP_TURN_SELECTOR)).some(isRendered)) return 'desktop';
  const thread = resolveChatGptLoggedOutThread(doc);
  return thread && Array.from(thread.querySelectorAll(LOGGED_OUT_MESSAGE_SELECTOR)).some(isRendered)
    ? 'loggedOut'
    : null;
}

/** Whether the page shows the logged-out page's messages and no desktop thread. */
export function isChatGptLoggedOutConversation(doc: Document = document): boolean {
  return readChatGptThreadKind(doc) === 'loggedOut';
}

export interface LoggedOutMessage {
  readonly role: 'user' | 'assistant';
  readonly host: HTMLElement;
  readonly body: HTMLElement | null;
  readonly key: string | null;
}

/** Only the original role wrappers own messages. A pending wrapper may still be mounting its body. */
export function loggedOutMessages(thread: HTMLElement): LoggedOutMessage[] {
  const rendered = renderedCheck(isRenderedNode);
  const seen = new Map<string, number>();
  const messages: LoggedOutMessage[] = [];
  const user = chatgptTurnSelector('userTurn', thread.ownerDocument);
  const assistant = chatgptLoggedOutAssistantSelector(thread);
  for (const host of thread.querySelectorAll<HTMLElement>(LOGGED_OUT_MESSAGE_SELECTOR)) {
    if (!rendered(host) || host.parentElement?.closest(LOGGED_OUT_MESSAGE_SELECTOR)) continue;
    const role = host.getAttribute('data-message-role');
    if (role !== 'user' && role !== 'assistant') continue;
    const key = host.id.trim() || host.getAttribute('data-message-id')?.trim() || null;
    const id = role + ':' + key;
    const prior = key ? seen.get(id) : undefined;
    if (prior !== undefined && messages[prior].body) continue;
    const selector = role === 'user' ? user : assistant;
    const body = host.matches(selector)
      ? host
      : (Array.from(host.querySelectorAll<HTMLElement>(selector)).find(
          (candidate) =>
            candidate.closest(LOGGED_OUT_MESSAGE_SELECTOR) === host && rendered(candidate),
        ) ?? null);
    if (prior !== undefined) {
      if (body) messages[prior] = { role, host, body, key };
      continue;
    }
    if (key) seen.set(id, messages.length);
    messages.push({ role, host, body, key });
  }
  return messages;
}

/** A streaming reply can have an empty data-message-streaming attribute, with Stop outside main. */
export function loggedOutGenerating(thread: HTMLElement): boolean {
  return Array.from(thread.querySelectorAll(chatgptStreamingSelector(true, thread))).some(
    isRendered,
  );
}

/** Temporary chats may stay on /, while unrelated pages can keep old chats hidden. */
export function chatgptIsConversationPage(doc: Document, url: string): boolean {
  try {
    return !!chatgptRouteId(new URL(url).pathname) || readChatGptThreadKind(doc) !== null;
  } catch {
    return false;
  }
}

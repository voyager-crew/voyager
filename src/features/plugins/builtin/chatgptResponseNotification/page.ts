import { hasStopLabel, isStopButton } from '@/core/chatgpt/composer';
import { REPLY_ID_ATTRIBUTE, TURN_ITEM_SELECTOR, findUserBubble } from '@/core/chatgpt/thread';
import { getSiteSelectorView } from '@/core/selectors';
import { nativeSiteComposerRoot } from '@/core/services/composer/siteInputReads';
import type { SiteAdapter } from '@/features/plugins/types';

import {
  BUNDLED_NOTIFICATION_SELECTORS,
  type ChatgptNotificationSelectors,
  hasNotificationSelectorFixes,
  notificationSelectorsOf,
} from '../chatgptNotificationSelectors';

/**
 * Read-only views of the ChatGPT page that the completion run inspects, as
 * measured live (October 2026, zh-CN UI, tab hidden throughout):
 * - The sent prompt's bubble (`userTurn`) renders at once; in a hidden tab its
 *   reply (`assistantTurn`, same `[data-turn-key]` item) appears only at the
 *   end, with the copy/read-aloud/regenerate row after it, in the frame the
 *   stop control goes away. A prompt the user just sent that is still waiting
 *   for its reply is the language-neutral generation signal.
 * - Opening a conversation can render a prompt before its reply too, which is
 *   why that signal needs a send from this page.
 * - No element carries a `data-testid`. In the composer (`composerRoot`) the
 *   stop control takes the voice button's slot: `button[type="button"]` with an
 *   inline svg and a localized label ("停止"). The other composer buttons draw
 *   sprite icons (`<use href>`); send (`sendButton`) is `type="submit"`.
 * - Earlier conversations of the tab stay in the DOM under a `display: none`
 *   ancestor, a stale composer and stop control included, so every reader
 *   skips unrendered nodes.
 */
const MAX_TITLE_LENGTH = 80;

function isRendered(element: Element): boolean {
  if (!(element instanceof HTMLElement)) return false;
  return !!(element.offsetWidth || element.offsetHeight || element.getClientRects().length);
}

function normalizeText(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

function queryAll(selector: string, root: ParentNode = document): Element[] {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return [];
  }
}

function closest(element: Element, selector: string): Element | null {
  try {
    return element.closest(selector);
  } catch {
    return null;
  }
}

export interface ChatGptPage {
  /** Whether a rendered composer shows a stop control under a label this build knows. */
  hasLabelledStopControl(): boolean;
  /** The latest rendered prompt has no rendered reply with text after it yet. */
  isAwaitingReply(): boolean;
  /** Whether a click landed on the composer's stop control. */
  isStopControlTarget(target: EventTarget | null): boolean;
  /** Whether a click or key press sends the composer's prompt. */
  isSendGesture(event: Event): boolean;
  getLatestReply(): HTMLElement | null;
  /** A keyed reply can only answer the prompt inside its own turn. */
  getPromptForReply(reply: HTMLElement | null): string;
}

function readPage(selectors: ChatgptNotificationSelectors): ChatGptPage {
  // Cached OFF aliases keep the baseline closest-root checks without new ownership inference.
  const online = getSiteSelectorView('chatgpt').semanticSource !== 'adapter';
  const repairedComposer = online && selectors.composer !== BUNDLED_NOTIFICATION_SELECTORS.composer;
  const repairedRoot =
    online && selectors.composerRoot !== BUNDLED_NOTIFICATION_SELECTORS.composerRoot;
  /** The roots of the rendered composers; a hidden earlier conversation keeps its own. */
  const composerRoots = (): Element[] => {
    const roots = new Set<Element>();
    for (const composer of queryAll(selectors.composer)) {
      if (!(composer instanceof HTMLElement)) continue;
      const root =
        repairedComposer && !repairedRoot
          ? nativeSiteComposerRoot('chatgpt', composer)
          : closest(composer, selectors.composerRoot);
      if (root && isRendered(composer)) roots.add(root);
    }
    return [...roots];
  };

  const getLatestReply = (): HTMLElement | null => {
    const replies = queryAll(selectors.assistantTurn);
    for (let index = replies.length - 1; index >= 0; index -= 1) {
      const reply = replies[index];
      if (reply instanceof HTMLElement && isRendered(reply) && normalizeText(reply.textContent))
        return reply;
    }
    return null;
  };

  const latestRenderedPrompt = (): Element | undefined =>
    queryAll(selectors.userTurn).filter(isRendered).at(-1);

  return {
    hasLabelledStopControl: () =>
      composerRoots().some((root) =>
        queryAll('button', root).some(
          (button) =>
            button instanceof HTMLButtonElement && hasStopLabel(button) && isRendered(button),
        ),
      ),

    isAwaitingReply: () => {
      const prompt = latestRenderedPrompt();
      if (!prompt) return false;
      const reply = getLatestReply();
      return !reply || !!(prompt.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_PRECEDING);
    },

    // Its label is localized, so a known label, or else the composer's only kind of
    // button that draws its icon inline rather than from the sprite, marks it.
    isStopControlTarget: (target) => {
      if (!(target instanceof Element)) return false;
      const button = target.closest('button');
      if (
        !button ||
        (repairedComposer || repairedRoot
          ? !composerRoots().some((root) => root.contains(button))
          : !closest(button, selectors.composerRoot))
      )
        return false;
      return isStopButton(button);
    },

    isSendGesture: (event) => {
      if (!(event.target instanceof Element)) return false;
      if (event.type === 'click') return !!closest(event.target, selectors.sendButton);
      if (event.type !== 'keydown' || !(event instanceof KeyboardEvent)) return false;
      return (
        event.key === 'Enter' &&
        !event.shiftKey &&
        !event.isComposing &&
        !!closest(event.target, selectors.composer)
      );
    },

    getLatestReply,

    getPromptForReply: (reply) => {
      const turn = reply ? closest(reply, TURN_ITEM_SELECTOR) : null;
      if (turn) return normalizeText(findUserBubble(turn, selectors.userTurn)?.textContent);
      return normalizeText(latestRenderedPrompt()?.textContent);
    },
  };
}

/** Freeze data at startup; prove each current operation's DOM only when the data differs. */
export function createChatGptPage(adapter: SiteAdapter | null): ChatGptPage {
  if (!hasNotificationSelectorFixes()) return readPage(notificationSelectorsOf(adapter));
  // A page can start before its renamed thread/composer mounts; reprove each current operation.
  const current = () => readPage(notificationSelectorsOf(adapter));
  return {
    hasLabelledStopControl: () => current().hasLabelledStopControl(),
    isAwaitingReply: () => current().isAwaitingReply(),
    isStopControlTarget: (target) => current().isStopControlTarget(target),
    isSendGesture: (event) => current().isSendGesture(event),
    getLatestReply: () => current().getLatestReply(),
    getPromptForReply: (reply) => current().getPromptForReply(reply),
  };
}

/** Which reply, and what it says: a regenerated reply gets a new id, a new send a new node. */
export function getReplyIdentity(reply: HTMLElement): string {
  return `${reply.getAttribute(REPLY_ID_ATTRIBUTE) ?? ''}|${normalizeText(reply.textContent)}`;
}

export { readConversationId } from '@/core/chatgpt/identity';
export { hasReplyActions } from '@/core/chatgpt/thread';
export function getChatGptConversationTitle(): string {
  const title = normalizeText(document.title.replace(/\s*[-|–]\s*ChatGPT\s*$/i, ''));
  if (!title || /^chatgpt$/i.test(title)) return '';
  return title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…` : title;
}

/**
 * A new chat is addressed in steps: `/` → `/c/local-chatgpt:<uuid>` while the
 * first reply is written → `/c/<id>` once the server names it. Those steps keep
 * the conversation; any other route change leaves it.
 */
export function isSameConversation(previous: string | null, next: string | null): boolean {
  if (previous === next) return true;
  const provisional = (id: string | null): boolean => id !== null && id.startsWith('local-');
  if (previous === null) return provisional(next);
  return provisional(previous) && next !== null && !provisional(next);
}

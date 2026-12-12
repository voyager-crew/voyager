import { GEMINI_PACKAGED_CONTENT } from '@/core/gemini/content/packaged';
import { resolveGeminiAnswerElement } from '@/core/gemini/content/reads';
import { createGeminiMountedRead } from '@/core/gemini/conversationTurns';
import type { GeminiTurnView } from '@/core/gemini/selectors';
import { createReactReplyLookup, findFirstElementBetweenTurns } from '@/core/gemini/turnPairs';

import { readAssistantExportElement } from './assistantExportElement';
import type { ConversationTurnDom } from './conversationTurnOperation';

type ResolveConversationRootOptions = {
  userSelectors: string[];
  doc?: Document;
};

export function filterOutDeepResearchImmersiveNodes<T extends HTMLElement>(elements: T[]): T[] {
  return elements.filter((element) => !element.closest('deep-research-immersive-panel'));
}

export { findFirstElementBetweenTurns };

/** How many siblings after a prompt are searched for its response when DOM order finds none. */
const SIBLING_RESPONSE_WINDOW = 8;

/**
 * The response that belongs to `user`: the first assistant node before the next
 * prompt, or else a response among the prompt's next few siblings.
 */
export function findAssistantForTurn(
  user: HTMLElement,
  nextUser: HTMLElement | undefined,
  assistants: readonly HTMLElement[],
  userSelector: string,
  assistantSelector: string,
  reactReply = createReactReplyLookup(assistants),
): HTMLElement | null {
  const react = reactReply(user);
  if (react.kind === 'react') return react.reply;
  const between = findFirstElementBetweenTurns(user, nextUser, assistants);
  if (between) return between;

  let sibling: HTMLElement | null = user;
  for (let step = 0; step < SIBLING_RESPONSE_WINDOW && sibling; step++) {
    sibling = sibling.nextElementSibling as HTMLElement | null;
    if (!sibling) break;
    if (sibling.matches(userSelector)) break;
    if (sibling.matches(assistantSelector)) return sibling;
  }
  return null;
}

/** A missing reply in a native snapshot is conclusive. Compatibility adapters
 * without a pairing index retain their sibling and DOM-order fallbacks. */
export function createAssistantLookup({
  replies,
  users,
  assistants,
  userSelector,
  assistantSelector,
}: Pick<
  ConversationTurnDom,
  'replies' | 'users' | 'assistants' | 'userSelector' | 'assistantSelector'
>) {
  if (replies) return (index: number) => replies.get(users[index]) ?? null;
  const reactReply = createReactReplyLookup(assistants);
  return (index: number) =>
    findAssistantForTurn(
      users[index],
      users[index + 1],
      assistants,
      userSelector,
      assistantSelector,
      reactReply,
    );
}

/** The element inside a Gemini response host that holds the answer itself. */
export function pickAssistantExportElement(
  assistantHost: HTMLElement,
  view?: GeminiTurnView,
): HTMLElement {
  return resolveGeminiAnswerElement(
    assistantHost,
    () => pickBundledAssistantExportElement(assistantHost),
    view,
  );
}

function pickBundledAssistantExportElement(assistantHost: HTMLElement): HTMLElement {
  return readAssistantExportElement(assistantHost, {
    content: GEMINI_PACKAGED_CONTENT['export.messageContent'],
    markdown: GEMINI_PACKAGED_CONTENT['export.markdown'].join(','),
    presentedAncestor: GEMINI_PACKAGED_CONTENT['export.presentedAncestor'].join(','),
    presentedContent: GEMINI_PACKAGED_CONTENT['export.presentedContent'].join(','),
    responseElement: GEMINI_PACKAGED_CONTENT['export.responseElement'].join(','),
  });
}

export {
  geminiUserTurnSelectors,
  geminiAssistantTurnSelectors,
} from '@/core/gemini/promptSelectors';

export function resolveConversationRoot({
  userSelectors,
  doc = document,
}: ResolveConversationRootOptions): HTMLElement {
  return createGeminiMountedRead().root(userSelectors, doc);
}

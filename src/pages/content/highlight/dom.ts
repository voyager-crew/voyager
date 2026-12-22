import { GEMINI_PACKAGED_CONTENT, GEMINI_THOUGHTS } from '@/core/gemini/content/packaged';
import { readGeminiContentTurns } from '@/core/gemini/conversationTurns';
import { resolveGeminiTurnOperation, type GeminiTurnView } from '@/core/gemini/selectors';
import { createReactTurnReader } from '@/core/gemini/turnPairs';
import {
  buildConversationIdFromUrl,
  extractConversationIdFromUrl,
} from '@/core/utils/conversationIdentity';
import { renderedCheck } from '@/core/utils/renderedElements';

import { getLegacyTurnIndex, makeTurnId, normalizeTurnId } from '../fork/turnId';
import { historyTimestampStore } from '../timestamp/historyTimestamps';

const ASSISTANT_CONTENT_SELECTORS = GEMINI_PACKAGED_CONTENT['content.highlightRoot'];
const ROOTS = ASSISTANT_CONTENT_SELECTORS.join(',');

export interface HighlightTurnDom {
  turnId: string;
  userElement: HTMLElement;
  assistantHost: HTMLElement;
  assistantRoot: HTMLElement;
  /** Every content root in the reply, `assistantRoot` first; a highlight may live in any of them. */
  assistantRoots: HTMLElement[];
}

export interface HighlightSelectionContext extends HighlightTurnDom {
  conversationId: string;
  conversationUrl: string;
  conversationTitle?: string;
}

/** The reply's content roots in selector priority, then page order; the host when none match. */
function listAssistantRoots(host: HTMLElement): HTMLElement[] {
  const roots = Array.from(host.querySelectorAll<HTMLElement>(ROOTS)).filter(
    (element) => !element.closest(GEMINI_THOUGHTS),
  );
  if (!roots.length) return [host];
  if (roots.length === 1) return roots;
  const buckets = ASSISTANT_CONTENT_SELECTORS.map((): HTMLElement[] => []);
  for (const root of roots) {
    const rank = ASSISTANT_CONTENT_SELECTORS.findIndex((selector) => root.matches(selector));
    buckets[rank].push(root);
  }
  return buckets.flat();
}

function getConversationTitle(users: HTMLElement[]): string | undefined {
  const title = document.title.trim();
  if (title && title !== 'Gemini' && title !== 'Google Gemini' && !title.startsWith('Gemini -')) {
    return title;
  }

  const firstUserText = users[0]?.textContent?.replace(/\s+/g, ' ').trim();
  if (!firstUserText) return undefined;
  return firstUserText.length > 80 ? `${firstUserText.slice(0, 77)}...` : firstUserText;
}

function readHighlightTurns(view: GeminiTurnView): HighlightTurnDom[] {
  const { users, replies } = readGeminiContentTurns(view, document, 'profile');
  const turns: HighlightTurnDom[] = [];
  const readReplies = createReactTurnReader();
  users.forEach((userElement, index) => {
    const assistantHost = replies.get(userElement);
    if (!assistantHost) return;

    const turnId = makeTurnId(userElement, index, readReplies);
    const assistantRoots = listAssistantRoots(assistantHost);
    turns.push({
      turnId,
      userElement,
      assistantHost,
      assistantRoot: assistantRoots[0],
      assistantRoots,
    });
  });

  return turns;
}

export function collectHighlightTurns(): HighlightTurnDom[] {
  const { value: turns } = resolveGeminiTurnOperation(
    readHighlightTurns,
    (turns) => turns.length > 0,
  );
  // A rejected online read must not leave turn ids on nodes that highlighting never accepted.
  turns.forEach(({ userElement, turnId }) => {
    if (userElement.dataset.turnId !== turnId) userElement.dataset.turnId = turnId;
  });
  return turns;
}

export function getHighlightSelectionContext(range: Range): HighlightSelectionContext | null {
  if (range.collapsed) return null;
  const target =
    range.commonAncestorContainer instanceof HTMLElement
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  if (!target || target.closest(GEMINI_THOUGHTS)) return null;

  const turns = collectHighlightTurns();
  const turn = turns.find(
    ({ assistantHost }) => assistantHost === target || assistantHost.contains(target),
  );
  if (!turn) return null;
  const stableTurnId = resolveMountedHighlightTurnId(turn.turnId);
  if (!stableTurnId) return null;

  const assistantRoot =
    turn.assistantRoots.find((root) => root.contains(target)) ?? turn.assistantHost;
  if (
    (!assistantRoot.contains(range.startContainer) && assistantRoot !== range.startContainer) ||
    (!assistantRoot.contains(range.endContainer) && assistantRoot !== range.endContainer)
  ) {
    return null;
  }

  const users = turns.map(({ userElement }) => userElement);
  const conversationUrl = `${location.origin}${location.pathname}${location.search}`;
  return {
    ...turn,
    turnId: stableTurnId,
    assistantRoot,
    conversationId: buildConversationIdFromUrl(conversationUrl),
    conversationUrl,
    conversationTitle: getConversationTitle(users),
  };
}

export function findHighlightTurn(turnId: string): HighlightTurnDom | null {
  const normalized = resolveStoredHighlightTurnId(turnId);
  if (!normalized) return null;
  return (
    collectHighlightTurns().find(
      (turn) => resolveMountedHighlightTurnId(turn.turnId) === normalized,
    ) ?? null
  );
}

/** Resolve persisted ids, including verified legacy aliases. */
export function resolveStoredHighlightTurnId(turnId: string): string | null {
  const nativeConversationId = extractConversationIdFromUrl(window.location.href);
  if (!nativeConversationId) return normalizeTurnId(turnId);
  return historyTimestampStore.resolveCanonicalTurnId(nativeConversationId, turnId);
}

/** A live positional fallback is never proof of full-conversation identity. */
export function resolveMountedHighlightTurnId(turnId: string): string | null {
  if (getLegacyTurnIndex(turnId) !== null) return null;
  return resolveStoredHighlightTurnId(turnId);
}

export function findScrollableAncestor(element: HTMLElement): HTMLElement {
  let current = element.parentElement;
  while (current && current !== document.body) {
    const style = getComputedStyle(current);
    if (style.overflowY === 'auto' || style.overflowY === 'scroll') return current;
    current = current.parentElement;
  }
  return (
    (document.scrollingElement as HTMLElement | null) ?? document.documentElement ?? document.body
  );
}

export function createHighlightVisibilityRead() {
  return renderedCheck((current) => {
    if (
      current.hasAttribute('hidden') ||
      current.hasAttribute('inert') ||
      current.getAttribute('aria-hidden') === 'true'
    ) {
      return false;
    }
    const style = window.getComputedStyle(current);
    return (
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      style.visibility !== 'collapse' &&
      style.contentVisibility !== 'hidden'
    );
  });
}

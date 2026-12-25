import { createReactTurnReader } from '@/core/gemini/turnPairs';
import { createContentExtractor } from '@/features/export/services/DOMContentExtractor';

import { buildGeminiAdapter } from '../export/adapter/platform/gemini';
import { resolveExportAdapter } from '../export/adapter/platformAdapters';
import { createAssistantLookup, pickAssistantExportElement } from '../export/conversationDom';
import { resolveConversationTurnOperation } from '../export/conversationTurnOperation';
import { makeTurnId } from './turnId';

/** A turn Fork can branch from. Its place in the list is the index `ForkChatPair` lists use. */
export interface ForkTurn {
  turnId: string;
  userElement: HTMLElement;
}

export interface ForkChatPair extends ForkTurn {
  user: string;
  assistant: string;
}

function normalizeText(text: string | null): string {
  if (!text) return '';
  return text.replace(/\s+/g, ' ').trim();
}

const readPlainText = (element: HTMLElement): string =>
  normalizeText(element.innerText || element.textContent || '');

/** Visit each turn on the page in order, with readers that extract its text only when called. */
function visitForkTurns(
  visit: (turn: ForkTurn, readUser: () => string, readAssistant: () => string) => void,
): void {
  const adapter = resolveExportAdapter();
  const turns = resolveConversationTurnOperation(
    adapter,
    (turns) => turns,
    ({ users }) => users.length > 0,
  );
  const { users, view } = turns;
  if (users.length === 0) return;

  // Rich extraction marks live code/images. Run it only after choosing the whole turn view.
  const extractor = createContentExtractor(
    adapter.site.id === 'gemini' ? buildGeminiAdapter(adapter.site, view) : adapter,
  );
  const replyAt = createAssistantLookup(turns);
  const readReplies = createReactTurnReader();
  users.forEach((userElement, index) => {
    const turnId = makeTurnId(userElement, index, readReplies);
    userElement.dataset.turnId = turnId;
    visit(
      { turnId, userElement },
      () => extractor.extractUserContent(userElement).text || readPlainText(userElement),
      () => {
        const host = replyAt(index);
        if (!host) return '';
        const reply = pickAssistantExportElement(host, view);
        return extractor.extractAssistantContent(reply).text || readPlainText(reply);
      },
    );
  });
}

export function collectForkChatPairs(): ForkChatPair[] {
  const pairs: ForkChatPair[] = [];
  visitForkTurns((turn, readUser, readAssistant) => {
    const user = readUser();
    const assistant = readAssistant();
    if (user || assistant) pairs.push({ ...turn, user, assistant });
  });
  return pairs;
}

/**
 * The turns `collectForkChatPairs` lists, without extracting the conversation. Plain text already
 * proves a turn has content; only a turn without any (say, just an image) needs the full read.
 */
export function collectForkTurns(): ForkTurn[] {
  const turns: ForkTurn[] = [];
  visitForkTurns((turn, readUser, readAssistant) => {
    if (readPlainText(turn.userElement) || readUser() || readAssistant()) turns.push(turn);
  });
  return turns;
}

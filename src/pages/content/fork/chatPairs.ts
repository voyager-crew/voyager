import { createReactTurnReader } from '@/core/gemini/turnPairs';
import { createContentExtractor } from '@/features/export/services/DOMContentExtractor';

import { buildGeminiAdapter } from '../export/adapter/platform/gemini';
import { resolveExportAdapter } from '../export/adapter/platformAdapters';
import { createAssistantLookup, pickAssistantExportElement } from '../export/conversationDom';
import { resolveConversationTurnOperation } from '../export/conversationTurnOperation';
import { makeTurnId } from './turnId';

export interface ForkChatPair {
  turnId: string;
  user: string;
  assistant: string;
  userElement: HTMLElement;
}

function normalizeText(text: string | null): string {
  if (!text) return '';
  return text.replace(/\s+/g, ' ').trim();
}

export function collectForkChatPairs(): ForkChatPair[] {
  const adapter = resolveExportAdapter();
  const turns = resolveConversationTurnOperation(
    adapter,
    (turns) => turns,
    ({ users }) => users.length > 0,
  );
  const { users, view } = turns;
  if (users.length === 0) return [];

  // Rich extraction marks live code/images. Run it only after choosing the whole turn view.
  const extractor = createContentExtractor(
    adapter.site.id === 'gemini' ? buildGeminiAdapter(adapter.site, view) : adapter,
  );
  const pairs: ForkChatPair[] = [];
  const replyAt = createAssistantLookup(turns);
  const readReplies = createReactTurnReader();
  for (let i = 0; i < users.length; i++) {
    const userEl = users[i];
    const turnId = makeTurnId(userEl, i, readReplies);
    userEl.dataset.turnId = turnId;

    const userExtracted = extractor.extractUserContent(userEl).text;
    const userText = userExtracted || normalizeText(userEl.innerText || userEl.textContent || '');
    const assistantHost = replyAt(i);

    let assistantText = '';
    if (assistantHost) {
      const assistantExportEl = pickAssistantExportElement(assistantHost, view);
      const extracted = extractor.extractAssistantContent(assistantExportEl).text;
      assistantText =
        extracted ||
        normalizeText(assistantExportEl.innerText || assistantExportEl.textContent || '');
    }
    if (userText || assistantText) {
      pairs.push({
        turnId,
        user: userText,
        assistant: assistantText,
        userElement: userEl,
      });
    }
  }
  return pairs;
}

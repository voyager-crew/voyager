import { assistantMessageId, userMessageId } from '@/core/chatgpt/thread';
import { hashString } from '@/core/utils/hash';
import { ChatGptHistoryReader, type ChatGptApiTurn } from '@/features/conversation/chatgpt/history';
import type { ExtractedContent } from '@/features/export/services/DOMContentExtractor';
import type { ExportAttachment } from '@/features/export/types/export';

import type { ChatGptThreadMessage } from './chatgptThread';

export {
  ChatGptHistoryReader,
  type ChatGptHistoryEndpoints,
  type ChatGptApiTurn,
  parseTurnsBefore,
  parseCurrentBranch,
  chatGptConversationId,
} from '@/features/conversation/chatgpt/history';

function content(body: string, attachments: readonly ExportAttachment[]): ExtractedContent {
  const lines = attachments.map(({ name }) => `📎 ${name}`).join('\n');
  return {
    text: [lines, body].filter(Boolean).join('\n\n'),
    // Empty, so PDF and image export lay the text out as plain paragraphs.
    html: '',
    attachments: [...attachments],
    hasImages: false,
    hasFormulas: false,
    hasTables: false,
    hasCode: false,
  };
}

/** Thread messages for turns the page never mounted; their hosts are detached placeholders. */
export function apiTurnMessages(turns: readonly ChatGptApiTurn[]): ChatGptThreadMessage[] {
  return turns.flatMap((turn) => {
    const fingerprint = `ids:${[...new Set(turn.ids)].sort().join(' ')}`;
    // The timeline hashes the bubble's text, which is the prompt as typed.
    const summary = turn.user.replace(/\s+/g, ' ').trim();
    const starHash = summary ? hashString(summary) : undefined;
    const messages: ChatGptThreadMessage[] = [];
    if (turn.user || turn.attachments.length) {
      messages.push({
        id: userMessageId(turn.key),
        turnKey: turn.key,
        role: 'user',
        content: content(turn.user, turn.attachments),
        host: document.createElement('div'),
        fingerprint,
        starHash,
      });
    }
    if (turn.assistant) {
      messages.push({
        id: assistantMessageId(turn.key),
        turnKey: turn.key,
        role: 'assistant',
        content: content(turn.assistant, []),
        host: document.createElement('div'),
        fingerprint,
        starHash,
      });
    }
    return messages;
  });
}

/** The reader the page's exports share for the content script's life. */
export const chatGptHistory = new ChatGptHistoryReader();

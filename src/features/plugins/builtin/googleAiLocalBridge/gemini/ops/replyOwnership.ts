/**
 * Which reply a `gemini-temp` placeholder wait owns. Live Gemini replaces the pending turn
 * when the chat gets its id, so element identity alone proves nothing: a replacement is
 * ours only if it answers the same prompt and continues the text seen so far. Anything
 * else means the tab moved to another chat.
 */
import { normalizeForCompare } from '../../shared/domUtils';
import { readGeminiTurnConversationId } from '../pageReaders';
import { readGeminiReplyBody } from '../replyState';

export interface GeminiReplyOwnership {
  /** Follow the reply after our prompt; `false` once it is another chat's. */
  follow(target: { user: HTMLElement; assistant: HTMLElement | null } | null): boolean;
  /** Our reply is on the page and Gemini's own metadata ties it to `conversationId`. */
  proves(conversationId: string): boolean;
}

export function createGeminiReplyOwnership(): GeminiReplyOwnership {
  let own: HTMLElement | null = null;
  let prompt = '';
  let body = '';
  return {
    follow(target) {
      const reply = target?.assistant;
      if (!target || !reply) return true;
      const nextPrompt = normalizeForCompare(target.user.textContent ?? '');
      const nextBody = readGeminiReplyBody(reply);
      if (own && reply !== own) {
        const continues = nextBody.startsWith(body) || body.startsWith(nextBody);
        if (own.isConnected || nextPrompt !== prompt || !continues) return false;
      }
      if (!own) prompt = nextPrompt;
      own = reply;
      if (nextBody.length > body.length) body = nextBody;
      return true;
    },
    proves(conversationId) {
      return !!own?.isConnected && readGeminiTurnConversationId(own) === conversationId;
    },
  };
}

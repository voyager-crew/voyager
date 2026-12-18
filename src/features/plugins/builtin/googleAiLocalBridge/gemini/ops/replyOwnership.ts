/**
 * Which reply a `gemini-temp` placeholder wait owns. Live Gemini replaces the pending turn
 * when the chat gets its id, so element identity alone proves nothing: a replacement is
 * ours only if it answers the same prompt and continues the text seen so far. The prompt
 * is bound on the first look, before any reply mounts. Anything else means the tab moved
 * to another chat.
 */
import { readGeminiTurnConversationId } from '../pageReaders';
import { readGeminiReplyBody } from '../replyState';
import { readGeminiAuthoredText } from '../sentPrompt';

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
      if (!target) return true;
      // The prompt is ours from the first look, before any reply mounts.
      const nextPrompt = readGeminiAuthoredText(target.user);
      if (nextPrompt) {
        if (prompt && nextPrompt !== prompt) return false;
        prompt = nextPrompt;
      }
      const reply = target.assistant;
      if (!reply) return true;
      const nextBody = readGeminiReplyBody(reply);
      if (own && reply !== own) {
        const continues = nextBody.startsWith(body) || body.startsWith(nextBody);
        if (own.isConnected || !continues) return false;
      }
      own = reply;
      if (nextBody.length > body.length) body = nextBody;
      return true;
    },
    proves(conversationId) {
      return !!own?.isConnected && readGeminiTurnConversationId(own) === conversationId;
    },
  };
}

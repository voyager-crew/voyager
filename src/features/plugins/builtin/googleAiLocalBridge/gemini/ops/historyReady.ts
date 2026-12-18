/**
 * Before a send into a saved chat, wait until Gemini has rendered that chat's history.
 * Live Firefox: a send made while `/app/<id>` still shows no turns went to a new chat
 * on Gemini's side, and the empty history made the reply of an earlier identical
 * prompt look like ours.
 */
import { type OpContext, budgetRemaining } from '../../shared/opContext';
import {
  hasGeminiHistoryLoading,
  readGeminiAssistantTurns,
  readGeminiConversationId,
  readGeminiTurnConversationId,
  readGeminiUserTurns,
} from '../pageReaders';

const HISTORY_TIMEOUT_MS = 20_000;

/**
 * Ready once the chat shows a user and an assistant turn, no turn names another chat
 * and Gemini shows no history load. On timeout the op fails before anything is typed.
 */
export async function waitForGeminiHistory(ctx: OpContext, conversationId: string): Promise<void> {
  let foreign: string | null = null;
  const loaded = await ctx.waitFor(
    () => {
      foreign = null;
      if (readGeminiConversationId() !== conversationId) return null;
      const users = readGeminiUserTurns();
      const assistants = readGeminiAssistantTurns();
      for (const turn of [...users, ...assistants]) {
        const owner = readGeminiTurnConversationId(turn);
        if (owner !== null && owner !== conversationId) {
          foreign = owner;
          return null;
        }
      }
      if (users.length === 0 || assistants.length === 0) return null;
      return hasGeminiHistoryLoading() ? null : true;
    },
    { timeoutMs: budgetRemaining(ctx, HISTORY_TIMEOUT_MS) },
  );
  if (loaded) return;
  if (foreign !== null) {
    ctx.fail('unverified', 'The chat shows turns of another conversation.', {
      reason: 'conversation-mismatch',
      expected: conversationId,
      actual: foreign,
    });
  }
  ctx.fail('unverified', 'The chat history did not load.', {
    reason: 'conversation-not-loaded',
    conversationId,
  });
}

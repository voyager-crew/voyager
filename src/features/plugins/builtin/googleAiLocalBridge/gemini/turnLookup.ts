/**
 * Finds a Gemini turn by the keys the bridge hands out (`afterUserTurnKey`,
 * `assistantTurnKey`), and with a sent prompt, checks that the turn still answers it.
 */
import type { ConversationMessage } from '@/core/conversation/reader';
import { createGeminiConversationReader } from '@/core/gemini/conversationReader';

import {
  type GeminiSentPrompt,
  findGeminiSentUser,
  isGeminiSentPrompt,
  isGeminiSentUser,
  readGeminiAuthoredText,
} from './sentPrompt';

function findPrompt(messages: readonly ConversationMessage[], key: string): HTMLElement | null {
  const users = messages.filter((turn) => turn.role === 'user');
  const match = users.find((user, i) => (user.key ?? 'gemini-user-' + i) === key);
  if (match) return match.host;
  // A synthetic key can arrive before the page has attached its native id.
  const synthetic = /^gemini-user-(\d+)$/.exec(key);
  return synthetic ? (users[Number(synthetic[1])]?.host ?? null) : null;
}

/**
 * The prompt sent as `afterUserTurnKey` and its reply. With `sent`, the prompt must
 * read as that text: after a re-render it is found again by its text, and a key that now
 * names another prompt gives `'other-prompt'`.
 */
/**
 * A turn found by a native key is the sent one if it has the sent text; one found by a
 * positional key must also sit at or after where the prompt was sent.
 */
function isOwnPrompt(
  messages: readonly ConversationMessage[],
  user: HTMLElement,
  key: string,
  sent: GeminiSentPrompt,
): boolean {
  return /^gemini-(?:user|assistant)-\d+$/.test(key)
    ? isGeminiSentUser(messages, user, sent)
    : isGeminiSentPrompt(user, sent.text);
}

type PromptTurn = { user: HTMLElement; assistant: HTMLElement | null; assistantIndex: number };
export function findAssistantTurnAfterUserKey(afterUserTurnKey: string): PromptTurn | null;
export function findAssistantTurnAfterUserKey(
  afterUserTurnKey: string,
  sent: GeminiSentPrompt | null,
): PromptTurn | 'other-prompt' | null;
export function findAssistantTurnAfterUserKey(
  afterUserTurnKey: string,
  sent: GeminiSentPrompt | null = null,
): PromptTurn | 'other-prompt' | null {
  const messages = createGeminiConversationReader().messages();
  let user = findPrompt(messages, afterUserTurnKey);
  if (sent !== null && (!user || !isOwnPrompt(messages, user, afterUserTurnKey, sent))) {
    const again = findGeminiSentUser(messages, sent);
    if (again) user = again;
    else if (user && !isGeminiSentPrompt(user, sent.text) && readGeminiAuthoredText(user)) {
      return 'other-prompt' as const;
    } else return null;
  }
  if (!user) return null;
  const assistants = messages.filter((turn) => turn.role === 'assistant');
  const assistantIndex = assistants.findIndex((turn) => turn.prompt === user);
  return { user, assistant: assistants[assistantIndex]?.host ?? null, assistantIndex };
}

type ReplyTurn = { element: HTMLElement; turnKey: string };
export function findGeminiAssistant(
  messages: readonly ConversationMessage[],
  key: string | null,
): ReplyTurn | null;
export function findGeminiAssistant(
  messages: readonly ConversationMessage[],
  key: string | null,
  sent: GeminiSentPrompt | null,
): ReplyTurn | 'other-prompt' | null;
export function findGeminiAssistant(
  messages: readonly ConversationMessage[],
  key: string | null,
  sent: GeminiSentPrompt | null = null,
): ReplyTurn | 'other-prompt' | null {
  const assistants = messages.filter((turn) => turn.role === 'assistant');
  if (sent !== null) {
    // The reply `turns.waitReply` handed back: it must still answer our prompt.
    const byKey = assistants.find((turn, i) => (turn.key ?? 'gemini-assistant-' + i) === key);
    if (
      byKey?.role === 'assistant' &&
      byKey.prompt &&
      isOwnPrompt(messages, byKey.prompt, key ?? '', sent)
    ) {
      return { element: byKey.host, turnKey: key as string };
    }
    // Ours may be remounting: wait for it rather than take an older prompt with its text.
    const again = findGeminiSentUser(messages, sent);
    const index = again ? assistants.findIndex((turn) => turn.prompt === again) : -1;
    const message = assistants[index];
    if (message)
      return { element: message.host, turnKey: message.key ?? 'gemini-assistant-' + index };
    const otherPrompt =
      byKey?.role === 'assistant' && byKey.prompt && !isGeminiSentPrompt(byKey.prompt, sent.text);
    return otherPrompt ? ('other-prompt' as const) : null;
  }
  let index =
    key === null
      ? assistants.length - 1
      : assistants.findIndex((turn, i) => (turn.key ?? 'gemini-assistant-' + i) === key);
  if (index < 0 && key !== null) {
    const prompt = findPrompt(messages, key);
    if (prompt) index = assistants.findIndex((turn) => turn.prompt === prompt);
  }
  const message = assistants[index];
  if (!message) return null;
  return { element: message.host, turnKey: message.key ?? 'gemini-assistant-' + index };
}

export function findAssistantTurnByKey(key: string) {
  return findGeminiAssistant(createGeminiConversationReader().messages(), key);
}

import type { ConversationMessage } from '@/core/conversation/reader';

import { turnSummary } from './turnHash';
import type { MountedTurn } from './turnMerge';

/**
 * The rendered user turns, in page order, with each reply that follows
 * another reply with no user turn between them. A ChatGPT scheduled task
 * keeps one prompt and appends a reply per run, so those runs get a marker
 * each; the first reply after a prompt is reached through the prompt's
 * marker, and a conversation with one reply per prompt adds none.
 *
 * `ownPrompt` finds a prompt that renders no text of its own (a comment on an
 * earlier reply, a file). Its first reply answers it, not the prompt before.
 */
export function mountedTurnsWithLaterReplies(
  messages: readonly ConversationMessage[],
  includeLaterReplies: boolean,
  ownPrompt?: (reply: HTMLElement) => Element | null,
): MountedTurn[] {
  const result: MountedTurn[] = [];
  let replied = false;
  let answered: Element | null = null;
  for (const message of messages) {
    const element = message.host;
    if (message.role === 'user') {
      result.push({ element, summary: turnSummary(element) });
      replied = false;
    } else if (includeLaterReplies) {
      const own = message.prompt ? null : (ownPrompt?.(element) ?? null);
      if (own && own !== answered) {
        answered = own;
        replied = false;
      }
      if (replied) result.push({ element, summary: turnSummary(element), reply: true });
      replied = true;
    }
  }
  return result;
}

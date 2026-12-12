import type { ConversationMessage } from '@/core/conversation/reader';

import { turnSummary } from './turnHash';
import type { MountedTurn } from './turnMerge';

/**
 * The rendered user turns, in page order, with each reply that follows
 * another reply with no user turn between them. A ChatGPT scheduled task
 * keeps one prompt and appends a reply per run, so those runs get a marker
 * each; the first reply after a prompt is reached through the prompt's
 * marker, and a conversation with one reply per prompt adds none.
 */
export function mountedTurnsWithLaterReplies(
  messages: readonly ConversationMessage[],
  includeLaterReplies: boolean,
): MountedTurn[] {
  const result: MountedTurn[] = [];
  let replied = false;
  for (const { role, host: element } of messages) {
    if (role === 'user') {
      result.push({ element, summary: turnSummary(element) });
      replied = false;
    } else if (includeLaterReplies) {
      if (replied) result.push({ element, summary: turnSummary(element), reply: true });
      replied = true;
    }
  }
  return result;
}

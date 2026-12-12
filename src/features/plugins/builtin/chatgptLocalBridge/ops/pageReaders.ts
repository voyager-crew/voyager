import { withPageSemanticSelectors } from '@/core/selectors';
import { chatgptAdapter } from '@/features/plugins/sites/adapters/chatgpt';
import type { SiteAdapter } from '@/features/plugins/types';

export {
  composerFormOf,
  findComposerField,
  findSendButton,
  hasStopControl,
  isEnabledButton,
} from '@/core/chatgpt/composer';
export { settledConversationId } from '@/core/chatgpt/identity';
export {
  USER_UNIT_SELECTOR,
  normalizeForCompare,
  conversationItems,
  findItem,
  readTurnKey,
  chatGptTurnRead,
  promptOf,
  generatedImagesOf,
  findReply,
  isImageOnlyReply,
  replyIdOf,
  findReplyByKey,
  replyTextOf,
  turnStateOf,
  isCompleteTurnState,
  turnStateAllowsFinish,
  hasThinkingSignal,
  thinkingSignalsOf,
  hashText,
} from '@/core/chatgpt/thread';

export function siteOf(adapter: SiteAdapter | null): SiteAdapter {
  return withPageSemanticSelectors(adapter ?? chatgptAdapter, [
    'composer',
    'composerRoot',
    'sendButton',
    'userTurn',
    'assistantTurn',
  ]);
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

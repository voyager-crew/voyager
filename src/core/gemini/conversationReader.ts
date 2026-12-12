import { readOwnedMenu } from '@/core/conversation/menu';
import type { ConversationMessage, ConversationReader } from '@/core/conversation/reader';
import { isRendered } from '@/core/utils/renderedElements';

import {
  findGeminiComposerField,
  findGeminiSendControl,
  hasGeminiStopControl,
} from './composer/controls';
import { hasGeminiReplyActivity, readGeminiMessageContent } from './content/message';
import { readGeminiAccountHash, readGeminiConversationId } from './conversationIdentity';
import { readGeminiMessageHosts } from './conversationTurns';
import {
  getBundledGeminiSelectorView,
  getGeminiSelectorView,
  type GeminiSelectorView,
} from './selectors';
import { acceptsGeminiSidebarElement } from './sidebar/proof';
import { firstVisibleSidebar, readGeminiSidebarElements } from './sidebar/queries';
import { indexGeminiReplies } from './turnPairs';

/** Never turn the React article's id into a message key: one article can hold many prompts. */
export function readGeminiMessageKey(
  host: Element,
  role: ConversationMessage['role'],
): string | null {
  for (const attr of ['data-turn-key', 'data-message-id', 'data-response-id', 'id']) {
    const value = host.getAttribute(attr)?.trim();
    if (value) return value;
  }
  const container = host.closest('.conversation-container')?.id.trim();
  return container ? container + ':' + role : null;
}

function readSidebar(doc: Document): HTMLElement | null {
  const key = 'sidebar.host';
  const read = (view: GeminiSelectorView) =>
    firstVisibleSidebar(readGeminiSidebarElements(doc, key, view).filter(isRendered));
  const original = read(getBundledGeminiSelectorView());
  const view = getGeminiSelectorView();
  if (!view.remoteKeys.has(key)) return original;
  try {
    const candidate = read(view);
    return acceptsGeminiSidebarElement(key, candidate, original) ? candidate : original;
  } catch {
    return original;
  }
}

function readTranscript(doc: Document) {
  const { root, users, assistants } = readGeminiMessageHosts(doc);
  const { ordered, owners, prompts } = indexGeminiReplies(users, assistants);
  const messages = ordered.map((host): ConversationMessage =>
    prompts.has(host)
      ? { role: 'user', host, key: readGeminiMessageKey(host, 'user') }
      : {
          role: 'assistant',
          host,
          key: readGeminiMessageKey(host, 'assistant'),
          prompt: owners.get(host) ?? null,
        },
  );
  return { root, messages, assistants };
}

export interface GeminiConversationReader extends ConversationReader {
  /** Repeated Bridge polls need pairing, without rescanning account or composer state. */
  messages(): readonly ConversationMessage[];
  sendButton(field?: HTMLElement | null): HTMLElement | null;
}

export function createGeminiConversationReader(doc: Document = document): GeminiConversationReader {
  const identity = () => {
    const account =
      doc.location?.hostname === 'gemini.google.com' ? readGeminiAccountHash(doc) : null;
    return {
      siteId: 'gemini',
      conversationId: readGeminiConversationId(doc.location?.pathname ?? ''),
      accountKey: account ? 'gemini:' + account : null,
    };
  };
  const composer = () => findGeminiComposerField(doc);
  return {
    siteId: 'gemini',
    identity,
    messages: () => readTranscript(doc).messages,
    read() {
      const { root, messages, assistants } = readTranscript(doc);
      const generating =
        hasGeminiStopControl(doc) ||
        (assistants.length > 0 && hasGeminiReplyActivity(root, new Set(assistants)));
      return { identity: identity(), root, messages, generating };
    },
    content: readGeminiMessageContent,
    composer,
    sendButton: (field = composer()) =>
      field?.ownerDocument === doc ? findGeminiSendControl(field) : null,
    sidebar: () => readSidebar(doc),
    menu: (trigger) => (trigger.ownerDocument === doc ? readOwnedMenu(trigger) : null),
  };
}

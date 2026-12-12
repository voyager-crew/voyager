import { readOwnedMenu } from '@/core/conversation/menu';
import { renderedRoot } from '@/core/conversation/mounted';
import type { ConversationMessage, ConversationReader } from '@/core/conversation/reader';
import type { SiteAdapter } from '@/features/plugins/types';

import { catalogContent } from '../catalog';
import { readAiStudioAccountKey } from './account';
import {
  findAiStudioComposerField,
  findAiStudioRunButton,
  isAiStudioRunning,
  readAiStudioPromptId,
} from './page';
import { isThoughtTurn, readAiStudioTurns } from './turns';

function messages(doc: Document): ConversationMessage[] {
  let prompt: HTMLElement | null = null;
  return readAiStudioTurns(doc).map(({ element: host, role }): ConversationMessage => {
    // The Bridge's positional fallback is only meaningful inside a single operation.
    const key = host.id || null;
    if (role === 'user') {
      prompt = host;
      return { role, host, key };
    }
    return { role: 'assistant', host, prompt, key };
  });
}

export function createAiStudioConversationReader(
  site: SiteAdapter,
  doc: Document,
): ConversationReader {
  const identity = () => ({
    siteId: site.id,
    conversationId: readAiStudioPromptId(
      (doc.location?.pathname ?? '').replace(/^\/u\/\d{1,2}(?=\/)/, ''),
    ),
    accountKey: readAiStudioAccountKey(doc),
  });
  return {
    siteId: site.id,
    identity,
    read: () => ({
      identity: identity(),
      root: doc.body,
      messages: messages(doc),
      generating: isAiStudioRunning(doc),
    }),
    content({ host }) {
      if (isThoughtTurn({ element: host })) {
        return { body: host, text: '', images: [], attachments: [], thoughts: [host] };
      }
      const chunks = host.querySelectorAll<HTMLElement>('ms-prompt-chunk');
      const body = chunks.length === 1 ? chunks[0] : host;
      return catalogContent(body, 'ms-agent-activity-steps');
    },
    composer: () => findAiStudioComposerField(doc),
    sendButton: () => findAiStudioRunButton(doc),
    menu: (trigger) =>
      trigger.ownerDocument === doc ? readOwnedMenu(trigger, site.folders?.rowMenu) : null,
    sidebar: () => renderedRoot(doc, site.folders?.sidebar),
  };
}

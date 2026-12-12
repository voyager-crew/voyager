import type { ConversationReader } from '@/core/conversation/reader';
import type { SiteAdapter } from '@/features/plugins/types';

/** Load just the current adapter. Never pull an export pipeline or a Bridge activator into a page probe. */
export async function loadConversationReader(
  site: SiteAdapter,
  doc: Document = document,
): Promise<ConversationReader> {
  switch (site.id) {
    case 'gemini':
      return (await import('@/core/gemini/conversationReader')).createGeminiConversationReader(doc);
    case 'chatgpt':
      return (await import('@/core/chatgpt/reader')).createChatGptConversationReader(doc);
    case 'aistudio':
      return (await import('./aistudio/reader')).createAiStudioConversationReader(site, doc);
    default:
      return (await import('./catalogReader')).createCatalogConversationReader(site, doc);
  }
}

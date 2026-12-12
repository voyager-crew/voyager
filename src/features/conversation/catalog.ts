import { readMountedMessages, renderedRoot } from '@/core/conversation/mounted';
import type { ConversationMessage, MessageContent } from '@/core/conversation/reader';
import {
  MESSAGE_ARTIFACTS,
  messageText,
  normalizeText,
  stripExportArtifacts,
} from '@/core/utils/messageContent';
import { isRendered, queryAll } from '@/core/utils/renderedElements';
import { parseSiteConversation } from '@/features/plugins/sites/siteConversation';
import type { SiteAdapter } from '@/features/plugins/types';

export function catalogConversationId(site: SiteAdapter, href: string): string | null {
  return (
    parseSiteConversation(
      { siteId: site.id, conversationIdPattern: site.conversationIdPattern },
      href,
    )?.id ?? null
  );
}

export function catalogRoot(site: SiteAdapter, doc: Document): HTMLElement | null {
  return site.selectors.scrollContainer
    ? renderedRoot(doc, site.selectors.scrollContainer)
    : doc.body;
}

export function catalogGenerating(site: SiteAdapter, doc: Document): boolean {
  return !!site.export?.generating && queryAll(doc, site.export.generating).some(isRendered);
}

/** Export window identity. A recycled row without its native key cannot prove continuity. */
function messageKey(
  site: SiteAdapter,
  host: HTMLElement,
  role: ConversationMessage['role'],
): string | null {
  const attribute = site.export?.messageKey;
  if (attribute) {
    const value = host.closest(`[${attribute}]`)?.getAttribute(attribute);
    if (value) return `${attribute}:${value}`;
  }
  if (site.export?.read === 'virtual') return null;
  for (const key of site.turnKeyAttributes ?? []) {
    const selector = `[${key}]`;
    const value =
      host.closest(selector)?.getAttribute(key) ?? host.querySelector(selector)?.getAttribute(key);
    if (value) return `${role}:${key}:${value}`;
  }
  return null;
}

export function catalogMessages(site: SiteAdapter, root: ParentNode): ConversationMessage[] {
  return readMountedMessages({
    root,
    user: site.selectors.userTurn,
    assistant: site.selectors.assistantTurn,
    readKey: (host, role) => messageKey(site, host, role),
  });
}

const CONTROLS =
  '.gv-export-msg-selector, [data-gv-component], [data-gv-layer], [data-gv-plugin], [role="button"]';

export function catalogText(host: HTMLElement, thinkingBlock?: string, limit?: number): string {
  const exclude = [MESSAGE_ARTIFACTS, CONTROLS, thinkingBlock].filter(Boolean).join(', ');
  return normalizeText(messageText(host, exclude, { limit }));
}

/** Sanitize only the clone. Export may need to capture diagram bindings before this step. */
export function cleanCatalogClone(element: HTMLElement, thinkingBlock?: string): void {
  stripExportArtifacts(element);
  element.querySelectorAll(CONTROLS).forEach((control) => control.remove());
  if (thinkingBlock) queryAll(element, thinkingBlock).forEach((thought) => thought.remove());
}

export function catalogContent(host: HTMLElement, thinkingBlock?: string): MessageContent {
  const thoughts = thinkingBlock ? queryAll<HTMLElement>(host, thinkingBlock) : [];
  const inBody = (node: Element) =>
    !node.closest(CONTROLS + ', button, [aria-hidden="true"]') &&
    !thoughts.some((thought) => thought.contains(node));
  return {
    body: host,
    text: catalogText(host, thinkingBlock),
    images: queryAll<HTMLImageElement>(host, 'img').filter(inBody),
    attachments: queryAll<HTMLElement>(host, 'a[download], video, audio').filter(inBody),
    thoughts,
  };
}

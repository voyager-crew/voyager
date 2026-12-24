import {
  chatgptUserText,
  extractUserImage,
  getUserAttachmentCandidates,
} from '@/core/chatgpt/content';
import { chatgptLoggedOutAssistantSelector } from '@/core/chatgpt/exportLocators';
import { chatgptRouteId, loggedOutConversationId } from '@/core/chatgpt/identity';
import { isChatGptLoggedOutConversation } from '@/core/chatgpt/loggedOut';
import { chatgptExportData } from '@/core/chatgpt/siteData';
import { resolveVisibleConversationRoot } from '@/core/chatgpt/thread';
import type { ExtractedContent } from '@/features/export/services/DOMContentExtractor';
import { fencedCode } from '@/features/export/services/exportCodeBlocks';
import { escapeHtml, escapeHtmlAttribute } from '@/features/export/services/exportDomPolicy';
import type { SiteAdapter } from '@/features/plugins/types';

import { chatgptCodeLanguageLabel } from '../chatgptCodeLanguage';
export { chatgptIsConversationPage } from '@/core/chatgpt/loggedOut';
import { exportSiteSnapshot } from '../exportSiteSnapshot';
import type { ExportPlatformAdapter } from './contract';

/** The logged-out page's tab title is ChatGPT's marketing copy, never the conversation's name. */
function isLoggedOutPage(): boolean {
  return (
    !!loggedOutConversationId(window.location.pathname) || isChatGptLoggedOutConversation(document)
  );
}

function extractTitle(): string {
  const title = isLoggedOutPage() ? '' : document.title?.trim();
  if (title && title !== 'ChatGPT' && title !== 'New chat') return title;

  const active = document.querySelector(chatgptExportData['export.activeConversation']);
  const activeTitle = active?.textContent?.trim();
  if (activeTitle) return activeTitle;

  const conversationId = chatgptRouteId();
  return conversationId ? `Conversation ${conversationId.slice(0, 8)}` : 'Untitled Conversation';
}

/** The visible conversation's `main`: ChatGPT keeps earlier pages in hidden ones. */
function resolveRoot(_userSelectors: string[], doc: Document = document): HTMLElement {
  return resolveVisibleConversationRoot(doc);
}

export function chatgptExtractUserText(
  _textLines: NodeListOf<HTMLElement>,
  textParts: string[],
  element: HTMLElement,
): void {
  const fallback = chatgptUserText(element);
  if (fallback) textParts.push(fallback);
}

function extractAssistantImage(
  child: Element,
  htmlParts: string[],
  textParts: string[],
  flags: Pick<ExtractedContent, 'hasImages' | 'hasFormulas' | 'hasTables' | 'hasCode'>,
  tagName?: string,
  _DEBUG?: boolean,
  processedImageSrcs?: Set<string>,
): boolean | undefined {
  if (tagName !== 'img' || !(child instanceof HTMLImageElement)) return;
  const image = child;
  if (image.getAttribute('aria-hidden') === 'true') return true;

  const src = image.getAttribute('src') || image.src || '';
  if (src && src !== 'about:blank' && !processedImageSrcs?.has(src)) {
    processedImageSrcs?.add(src);
    flags.hasImages = true;
    const alt = image.getAttribute('alt')?.trim() || 'Image';
    htmlParts.push(`<img src="${escapeHtmlAttribute(src)}" alt="${escapeHtmlAttribute(alt)}" />`);
    textParts.push(`\n![${alt.replace(/\]/g, '\\]')}](${src})\n`);
  }
  return true;
}

export function chatgptExtractFormula(
  child: Element,
  flags: Pick<ExtractedContent, 'hasImages' | 'hasFormulas' | 'hasTables' | 'hasCode'>,
  htmlParts: string[],
  textParts: string[],
): boolean | undefined {
  if (!child.classList.contains('katex-display') && !child.classList.contains('katex')) return;
  const source = child.closest('[data-math-source]') ?? child.closest('[role="math"]');
  const latex = (
    source?.getAttribute('data-math-source') ||
    source?.getAttribute('aria-label') ||
    ''
  ).trim();
  if (!latex) return;

  flags.hasFormulas = true;
  htmlParts.push(
    `<div class="math-block" data-math="${escapeHtmlAttribute(latex)}">${child.outerHTML}</div>`,
  );
  textParts.push(`\n$$\n${latex}\n$$\n`);
  return true;
}

/** Block chrome ChatGPT leaves out of its own copy: language label, wrap and copy buttons. */
const COPY_EXCLUDED_SELECTOR = chatgptExportData['export.copyExcluded'];
/** ChatGPT's own Mermaid drawing; the finished chart keeps no source to export. */
const MERMAID_PREVIEW_SELECTOR = chatgptExportData['export.mermaidPreview'];
const LANGUAGE_ID = /^[a-z0-9_+#.-]{1,32}$/i;
const PLAIN_TEXT_IDS = new Set(['plaintext', 'plain', 'text', 'txt']);

/** The header label names the language, localized: 纯文本 or "Plain text" mean none. */
function readCodeLanguageLabel(block: Element): string {
  const label = chatgptCodeLanguageLabel(block);
  if (!LANGUAGE_ID.test(label)) return '';
  const language = label.toLowerCase();
  return PLAIN_TEXT_IDS.has(language) ? '' : language;
}

function extractCodeBlock(
  codeBlockSelector: string,
  child: Element,
  htmlParts: string[],
  textParts: string[],
  flags: Pick<ExtractedContent, 'hasImages' | 'hasFormulas' | 'hasTables' | 'hasCode'>,
  tagName?: string,
): boolean | undefined {
  if (child.matches(COPY_EXCLUDED_SELECTOR)) return true;
  if (child.matches(MERMAID_PREVIEW_SELECTOR) && !child.querySelector('pre, code')) return true;
  // ChatGPT dropped `pre` and `language-*` for this block; read it by its copy markers, or
  // its header label and buttons export as prose.
  if (tagName !== 'pre' && !child.matches(codeBlockSelector)) return;
  const codeElement =
    Array.from(child.querySelectorAll('code')).find(
      (code) => !code.closest(COPY_EXCLUDED_SELECTOR),
    ) ?? (tagName === 'pre' ? child : null);
  if (!codeElement) return true;
  const code = codeElement.textContent || '';
  const className = (codeElement.getAttribute('class') || '').toLowerCase();
  const language =
    className.match(/language-([a-z0-9]+)/i)?.[1] ??
    readCodeLanguageLabel(child.querySelector(codeBlockSelector) ?? child);
  if (code.trim()) {
    flags.hasCode = true;
    htmlParts.push(`<pre><code class="language-${language}">${escapeHtml(code)}</code></pre>`);
    textParts.push(`\n${fencedCode(language, code)}\n`);
    (child as Element & { processedByGV?: boolean }).processedByGV = true;
    if (codeElement !== child) {
      (codeElement as Element & { processedByGV?: boolean }).processedByGV = true;
    }
  }
  return true;
}

export function chatgptExtractInlineFormula(
  element: Element,
  htmlParts: string[],
  textParts: string[],
): boolean | undefined {
  if (!element.classList.contains('katex-display') && !element.classList.contains('katex')) return;
  const source = element.closest('[data-math-source]') ?? element.closest('[role="math"]');
  const latex = (
    source?.getAttribute('data-math-source') ||
    source?.getAttribute('aria-label') ||
    ''
  ).trim();
  if (!latex) return;

  const display =
    element.classList.contains('katex-display') || element.closest('.katex-display') != null;
  htmlParts.push(
    `<span class="${display ? 'math-block' : 'math-inline'}" data-math="${escapeHtmlAttribute(latex)}">${element.outerHTML}</span>`,
  );
  textParts.push(display ? `\n$$\n${latex}\n$$\n` : `$${latex}$`);
  return true;
}

export function buildChatGptAdapter(provided: SiteAdapter): ExportPlatformAdapter {
  const site = exportSiteSnapshot(provided);
  return {
    site,
    siteId: site.id,
    getUserSelectors: () => [site.selectors.userTurn],
    getAssistantSelectors: () => [
      site.selectors.assistantTurn,
      chatgptLoggedOutAssistantSelector(),
    ],
    extractConversationTitle: extractTitle,
    extractConversationIdFromUrl: chatgptRouteId,
    resolveConversationRoot: resolveRoot,
    extractUserImage,
    extractUserText: chatgptExtractUserText,
    getUserAttachmentCandidates,
    extractAssistantImage,
    extractFormula: chatgptExtractFormula,
    // Reprove the frozen catalog value at extraction time; a later DOM may invalidate its host.
    extractCodeBlock: (child, html, text, flags, tag) =>
      extractCodeBlock(site.selectors.codeBlock, child, html, text, flags, tag),
    extractInlineFormula: chatgptExtractInlineFormula,
  };
}

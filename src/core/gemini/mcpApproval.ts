import approval from '@/features/plugins/catalog/sites/gemini/selector-data/mcp-approval-packaged.json';

import { GEMINI_PACKAGED_CONTENT } from './content/packaged';

/**
 * Gemini's DevMode MCP tools ask for approval with a confirmation card inside
 * the model turn. Pressing one of its buttons sends a user turn whose text is
 * the button label (or, briefly, an `action_card_content` link), which is not
 * a prompt the user wrote.
 */

const APPROVAL_LINK = /^https?:\/\/(?:www\.)?googleusercontent\.com\/action_card_content\/\S+$/i;
const MEDIA = 'img, video, canvas, iframe, svg';

function normalize(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

/** The request text Gemini sends for a card button press. */
export function isGeminiMcpApprovalLink(text: string | null | undefined): boolean {
  return APPROVAL_LINK.test((text ?? '').trim());
}

/** Button labels of every approval card on the page, read in the page's own locale. */
export function readGeminiMcpApprovalLabels(root: ParentNode = document): ReadonlySet<string> {
  const labels = new Set<string>();
  for (const button of root.querySelectorAll(approval['turn.mcpApprovalCardButton'])) {
    const label = normalize(button.textContent);
    if (label) labels.add(label);
    const aria = normalize(button.getAttribute('aria-label'));
    if (aria) labels.add(aria);
  }
  return labels;
}

/** True for the user turn an approval button press inserts. A typed label only counts
 * while a card offering that label is on the page. */
export function isGeminiMcpApprovalPrompt(
  text: string | null | undefined,
  labels: ReadonlySet<string>,
): boolean {
  if (isGeminiMcpApprovalLink(text)) return true;
  const normalized = normalize(text);
  return !!normalized && labels.has(normalized);
}

/** Reads the page's card labels once and tests prompts against them. */
export function createGeminiMcpApprovalTest(root: ParentNode = document) {
  let labels: ReadonlySet<string> | null = null;
  return (text: string | null | undefined): boolean => {
    if (isGeminiMcpApprovalLink(text)) return true;
    labels ??= readGeminiMcpApprovalLabels(root);
    return isGeminiMcpApprovalPrompt(text, labels);
  };
}

function isPending(card: Element): boolean {
  return Array.from(card.querySelectorAll(approval['turn.mcpApprovalCardButton'])).some(
    (button) => button.getAttribute('aria-disabled') !== 'true' && !button.hasAttribute('disabled'),
  );
}

function hasContentBesidesCards(response: Element): boolean {
  const roots = response.querySelectorAll(GEMINI_PACKAGED_CONTENT['export.messageContent']);
  return Array.from(roots.length ? roots : [response]).some((root) => {
    const clone = root.cloneNode(true) as Element;
    clone
      .querySelectorAll(
        `${approval['turn.mcpApprovalCardHost']}, ${approval['turn.mcpApprovalCard']}`,
      )
      .forEach((node) => node.remove());
    return !!clone.textContent?.trim() || !!clone.querySelector(MEDIA);
  });
}

/** A model turn that stops at an approval card is waiting for the user, not finished. */
export function isAwaitingGeminiMcpApproval(response: Element | null | undefined): boolean {
  const cards = response?.querySelectorAll(approval['turn.mcpApprovalCard']);
  if (!response || !cards?.length) return false;
  return Array.from(cards).some(isPending) || !hasContentBesidesCards(response);
}

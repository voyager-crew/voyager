import { filterTopLevel } from '@/core/utils/array';
import approval from '@/features/plugins/catalog/sites/gemini/selector-data/mcp-approval-packaged.json';

import { GEMINI_NON_ANSWER_PANELS, GEMINI_PACKAGED_CONTENT } from './content/packaged';

/**
 * Gemini's DevMode MCP tools ask for approval with a confirmation card inside
 * the model turn that made the tool call. Pressing one of its buttons sends a
 * user turn whose text is the button label (or, briefly, an
 * `action_card_content` link), which is not a prompt the user wrote.
 */

const APPROVAL_LINK = /^https?:\/\/(?:www\.)?googleusercontent\.com\/action_card_content\/\S+$/i;
const CARD = approval['turn.mcpApprovalCard'];
const BUTTON = approval['turn.mcpApprovalCardButton'];
const CARD_HOST = `${approval['turn.mcpApprovalCardHost']}, ${CARD}`;
/** Card hosts, for readers that must leave the card's server name and arguments out. */
export const GEMINI_MCP_APPROVAL_CARD_HOSTS = CARD_HOST;
const CONTENT_ROOTS = GEMINI_PACKAGED_CONTENT['content.timelinePreview'].join(',');
const MEDIA = 'img, video, canvas, iframe';
const NOT_ANSWER = [
  CARD_HOST,
  GEMINI_NON_ANSWER_PANELS,
  'button',
  '[role="button"]',
  '[aria-hidden="true"]',
  '[hidden]',
  '[class*="visually-hidden" i]',
].join(', ');

function normalize(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

/** The request text Gemini sends for a card button press. */
export function isGeminiMcpApprovalLink(text: string | null | undefined): boolean {
  return APPROVAL_LINK.test((text ?? '').trim());
}

/** Cheap pre-check before a transcript read: a card, or a link-only prompt, on the page. */
export function hasGeminiMcpApprovalEvidence(doc: Document, latestPrompt: string): boolean {
  return isGeminiMcpApprovalLink(latestPrompt) || !!doc.querySelector(CARD);
}

function cardsIn(response: Element): Element[] {
  return Array.from(response.querySelectorAll(CARD));
}

function decisionButtons(card: Element): Element[] {
  return Array.from(card.querySelectorAll(BUTTON));
}

function labelsOf(cards: readonly Element[]): Set<string> {
  const labels = new Set<string>();
  for (const button of cards.flatMap(decisionButtons)) {
    const label = normalize(button.textContent);
    if (label) labels.add(label);
  }
  return labels;
}

/** Text or media outside approval cards, controls, thoughts and hidden labels. */
export function hasGeminiAnswerContent(response: Element): boolean {
  const roots = filterTopLevel(
    Array.from(response.querySelectorAll(CONTENT_ROOTS)).filter((root) => !root.closest(CARD_HOST)),
  );
  return (roots.length ? roots : [response]).some((root) => {
    const walker = root.ownerDocument.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (node.nodeType === Node.TEXT_NODE)
            return node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
          const element = node as Element;
          if (element.matches(NOT_ANSWER)) return NodeFilter.FILTER_REJECT;
          return element.matches(MEDIA) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        },
      },
    );
    return walker.nextNode() !== null;
  });
}

/** The turn holds an approval card, answered or not. */
export function hasGeminiMcpApprovalCard(response: Element | null | undefined): boolean {
  return !!response?.querySelector(CARD);
}

/** A model turn that only asks for approval: never a finished reply, answered or not. */
export function isGeminiMcpApprovalReply(response: Element | null | undefined): boolean {
  return !!response && cardsIn(response).length > 0 && !hasGeminiAnswerContent(response);
}

/** A card in this turn still offers its decision buttons. */
export function hasPendingGeminiMcpApproval(response: Element | null | undefined): boolean {
  return (
    !!response &&
    cardsIn(response)
      .flatMap(decisionButtons)
      .some(
        (button) =>
          button.getAttribute('aria-disabled') !== 'true' && !button.hasAttribute('disabled'),
      )
  );
}

/** Gemini stops here for the user's decision, so the turn is not a finished reply. */
export function isAwaitingGeminiMcpApproval(response: Element | null | undefined): boolean {
  return isGeminiMcpApprovalReply(response) || hasPendingGeminiMcpApproval(response);
}

/**
 * The user turns of one transcript that are approval presses, in document order.
 * A label counts only when it belongs to a card in the model turns since the
 * last real prompt; a card-less or empty model turn in between keeps that chain,
 * a reply with an answer ends it. An action_card_content link always counts.
 */
export function findGeminiMcpApprovalTurns<T>(
  users: readonly T[],
  replyOf: (user: T) => Element | null | undefined,
  textOf: (user: T) => string,
  scope: ParentNode,
): Set<T> {
  const approvals = new Set<T>();
  const anyCard = !!scope.querySelector(CARD);
  let labels: Set<string> | null = null;
  for (const user of users) {
    const text = textOf(user);
    if (isGeminiMcpApprovalLink(text) || (labels?.has(normalize(text)) ?? false))
      approvals.add(user);
    else labels = null;
    if (!anyCard) continue;
    const reply = replyOf(user);
    if (!reply) continue;
    const cards = cardsIn(reply);
    if (cards.length) labels = labelsOf(cards);
    else if (hasGeminiAnswerContent(reply)) labels = null;
  }
  return approvals;
}

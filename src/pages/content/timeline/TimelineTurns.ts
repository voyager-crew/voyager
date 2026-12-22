import { GEMINI_PACKAGED_CONTENT, GEMINI_NON_ANSWER_PANELS } from '@/core/gemini/content/packaged';
import type { createGeminiMountedRead } from '@/core/gemini/conversationTurns';
import {
  findGeminiMcpApprovalTurns,
  GEMINI_MCP_APPROVAL_CARD_HOSTS,
} from '@/core/gemini/mcpApproval';
import { getGeminiTurnView, type GeminiTurnView } from '@/core/gemini/selectors';
import { isGeminiTurnMatch, readGeminiTurnMatches } from '@/core/gemini/turnIntegrity';
import { createReactTurnReader, indexGeminiReplies } from '@/core/gemini/turnPairs';
import { filterTopLevel } from '@/core/utils/array';
import { messageText } from '@/core/utils/messageContent';
import { USER_LATEX_ORIGINAL_ATTRIBUTE } from '@/core/utils/userLatexSource';
import type { TimelineMarker } from '@/features/timeline/types';

import { readServerTurnId } from '../fork/turnId';
import { normalizeTurnText } from './normalizeTurnText';
import {
  planTimelineTurnIds,
  type TimelineTurnIdAssignment,
  type TimelineTurnIdentity,
} from './timelineTurnIds';

interface TextSnapshot {
  readonly role: 'user' | 'assistant';
  readonly summary: string;
}

export interface TimelineTurnPlan {
  readonly mountedCount: number;
  readonly markers: TimelineMarker[];
  readonly ids: readonly TimelineTurnIdAssignment[];
  readonly lastReply?: HTMLElement;
  /** Mounted user turns that are MCP approval presses and get no marker. */
  readonly approvalCount: number;
}

const PREVIEW_ARTIFACTS =
  '[class*="visually-hidden" i], [hidden], .gv-fork-btn, .gv-fork-indicator-group';
const ARIA_HIDDEN = '[aria-hidden="true" i]';
const PREVIEW_SKIP = `${PREVIEW_ARTIFACTS}, ${ARIA_HIDDEN}`;
// Gemini supplies a screen-reader copy and marks the displayed prompt lines
// aria-hidden. Keep the exclusion on their ancestors, controls and replies.
const USER_PREVIEW_SKIP = `${PREVIEW_ARTIFACTS}, ${ARIA_HIDDEN}:not(${GEMINI_PACKAGED_CONTENT['export.userLinesFallback']})`;
const ASSISTANT_PREVIEW_CONTENT_SELECTOR =
  GEMINI_PACKAGED_CONTENT['content.timelinePreview'].join(',');
const ASSISTANT_PREVIEW_SKIP_SELECTOR = `${GEMINI_NON_ANSWER_PANELS}, ${GEMINI_MCP_APPROVAL_CARD_HOSTS}, ${PREVIEW_SKIP}, button, [role="button"]:not(mark.gv-highlight-mark)`;
const ASSISTANT_PREVIEW_CHAR_BUDGET = 600;

// Only inline visibility matters inside an already selected, rendered host.
// Reading computed styles for each token would force layout on streaming replies.
const HIDDEN_STYLE = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\b/i;
function hiddenByStyle(element: Element): boolean {
  const style = element.getAttribute('style');
  return !!style && HIDDEN_STYLE.test(style);
}

function answerContent(root: HTMLElement): Element {
  const first = root.querySelector(ASSISTANT_PREVIEW_CONTENT_SELECTOR);
  if (!first) return root;
  const excluded = (element: Element) =>
    element.matches(ASSISTANT_PREVIEW_SKIP_SELECTOR) || hiddenByStyle(element);
  for (let node: Element | null = first; node && node !== root; node = node.parentElement) {
    if (!excluded(node)) continue;
    // A cached answer or a thought panel can precede the actual answer.
    // Stop at the first visible match and skip entire hidden subtrees.
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
      acceptNode(candidate) {
        if (!(candidate instanceof Element) || excluded(candidate)) return NodeFilter.FILTER_REJECT;
        return candidate.matches(ASSISTANT_PREVIEW_CONTENT_SELECTOR)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    });
    const visible = walker.nextNode();
    return visible instanceof Element ? visible : root;
  }
  return first;
}

/** Reads Gemini turn text and preserves identity across DOM remounts. */
export class TimelineTurns {
  private readonly turnIdByIndex = new Map<number, string>();
  private previews = new WeakMap<Node, TextSnapshot | null>();
  private previewRoot: HTMLElement | null = null;
  private previewObserver: MutationObserver | null = null;
  private lastReply?: WeakRef<HTMLElement>;
  /** Approval presses in the last committed plan; they are mounted turns without a marker. */
  approvalCount = 0;
  onPreviewChange?: (lastReplyOnly: boolean) => void;

  onlyLastReplyTextChanged(records: MutationRecord[]): boolean {
    const reply = this.lastReply?.deref();
    return (
      !!reply &&
      records.every(
        (record) =>
          record.type === 'childList' &&
          reply.contains(record.target) &&
          Array.from(record.addedNodes).every((node) => node.nodeType === Node.TEXT_NODE) &&
          Array.from(record.removedNodes).every((node) => node.nodeType === Node.TEXT_NODE),
      )
    );
  }

  // Only the final answer can stream without moving a subsequent prompt.
  lastReplyText(): string | undefined {
    const reply = this.lastReply?.deref();
    if (reply?.isConnected && this.previewRoot?.contains(reply))
      return this.readPreview(reply, 'assistant');
    return undefined;
  }

  // The engine drains its own observer when it edits search highlights. Keep
  // one independent queue per live transcript so synchronous reads see edits.
  observePreviews(root: HTMLElement | null): void {
    if (this.previewRoot === root) return;
    this.previewRoot = root;
    this.lastReply = undefined;
    this.previewObserver?.disconnect();
    this.previews = new WeakMap();
    this.previewObserver = root
      ? new MutationObserver((records) => {
          const affected = this.invalidatePreviews(records);
          if (affected) this.onPreviewChange?.(affected === 'last');
        })
      : null;
    if (root)
      this.previewObserver?.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributeOldValue: true,
        attributeFilter: [
          'class',
          'role',
          'data-test-id',
          'alt',
          USER_LATEX_ORIGINAL_ATTRIBUTE,
          'style',
          'hidden',
          'aria-hidden',
        ],
      });
  }

  private invalidatePreviews(records: MutationRecord[]): 'all' | 'last' | undefined {
    let changed: 'all' | 'last' | undefined;
    const last = this.lastReply?.deref();
    for (const record of records) {
      if (
        record.attributeName === 'style' &&
        record.target instanceof Element &&
        HIDDEN_STYLE.test(record.oldValue ?? '') === hiddenByStyle(record.target)
      )
        continue;
      let affected = false;
      for (let node: Node | null = record.target; node; node = node.parentNode) {
        if (this.previews.has(node)) {
          this.previews.set(node, null);
          affected = true;
        }
      }
      // Child-list changes already reach the engine through its wider observer.
      if (affected && record.type !== 'childList') {
        if (last?.contains(record.target) && last !== record.target) changed ??= 'last';
        else changed = 'all';
      }
      // A detached host can be edited off-screen and reinserted unchanged.
      if (!affected && record.removedNodes.length) {
        this.previews = new WeakMap();
        break;
      }
    }
    return changed;
  }

  plan(
    container: HTMLElement,
    selector: string,
    previousMarkers: readonly TimelineMarker[] = [],
    view: GeminiTurnView = getGeminiTurnView(),
    mounted?: ReturnType<typeof createGeminiMountedRead>,
  ): TimelineTurnPlan {
    if (this.previewObserver) this.invalidatePreviews(this.previewObserver.takeRecords());
    // The live turn source owns page visibility. Planning an already selected
    // set of nodes must not force an additional style or layout pass.
    const rawElements = mounted
      ? mounted.prompts(container, selector)
      : Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(isGeminiTurnMatch);
    const mountedCount = rawElements.length;
    const elements = this.filterTopLevel(rawElements);
    if (!elements.length) return { mountedCount, markers: [], ids: [], approvalCount: 0 };

    // Repeated prompts can share an offsetParent-relative offsetTop. The
    // viewport delta between two bounding boxes is independent of scrolling.
    const turns: (TimelineTurnIdentity & { offset: number })[] = [];
    const seen = new Set<string>();
    const readReplies = createReactTurnReader();
    let firstTop = 0;
    for (const element of elements) {
      const top = element.getBoundingClientRect().top;
      if (!turns.length) firstTop = top;
      const offset = top - firstTop;
      const summary = this.readPreview(element, 'user');
      const key = `${summary}|${Math.round(offset)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      turns.push({
        element,
        summary,
        offset,
        serverId: readServerTurnId(element, readReplies),
        existingId: element.dataset?.turnId?.trim() || '',
      });
    }
    const assistants = readGeminiTurnMatches(
      container,
      [view.profiles['turn.assistant'].join(',')],
      false,
      mounted?.accepts,
    );
    const { replies } = indexGeminiReplies(
      turns.map(({ element }) => element),
      assistants,
    );
    const ids = planTimelineTurnIds(turns, { turnIdByIndex: this.turnIdByIndex, previousMarkers });
    // MCP approval presses are user turns, but not prompts. They keep their
    // place in id allocation so positional ids of later prompts stay stable,
    // and their replies belong to the prompt that started the tool calls.
    const approvals = findGeminiMcpApprovalTurns(
      turns,
      ({ element }) => replies.get(element),
      ({ summary }) => summary,
      container,
    );
    const shown: { index: number; replies: HTMLElement[] }[] = [];
    turns.forEach((turn, index) => {
      const reply = replies.get(turn.element);
      if (!approvals.has(turn)) shown.push({ index, replies: reply ? [reply] : [] });
      else if (reply) shown.at(-1)?.replies.push(reply);
    });
    const approvalCount = approvals.size;
    if (!shown.length) return { mountedCount, markers: [], ids, approvalCount };
    const first = turns[shown[0].index].offset;
    const span = Math.max(1, turns[shown[shown.length - 1].index].offset - first);
    const markers = shown.map(({ index, replies: owned }) => {
      const { element, summary, offset } = turns[index];
      let assistantSummary = '';
      for (let at = owned.length - 1; at >= 0 && !assistantSummary; at -= 1)
        assistantSummary = this.readPreview(owned[at], 'assistant');
      return {
        id: ids[index].id,
        element,
        summary,
        assistantSummary,
        baseN: Math.max(0, Math.min(1, (offset - first) / span)),
        starred: false,
      };
    });
    // Only the newest reply streams, and it belongs to the last marker.
    const lastReply = shown[shown.length - 1].replies.at(-1);
    return { mountedCount, markers, ids, lastReply, approvalCount };
  }

  commit(plan: TimelineTurnPlan): TimelineMarker[] {
    this.approvalCount = plan.approvalCount;
    this.lastReply = plan.lastReply ? new WeakRef(plan.lastReply) : undefined;
    plan.ids.forEach(({ element, index, id, writeDom }) => {
      if (writeDom) {
        try {
          if (element.dataset) element.dataset.turnId = id;
        } catch {}
      }
      this.turnIdByIndex.set(index, id);
    });
    return plan.markers;
  }

  getTurnTextCached(element: HTMLElement | null): string {
    if (this.previewObserver) this.invalidatePreviews(this.previewObserver.takeRecords());
    return element ? this.readPreview(element, 'user') : '';
  }

  private readPreview(element: HTMLElement, role: TextSnapshot['role']): string {
    const live = this.previewRoot?.contains(element);
    const cached = live ? this.previews.get(element) : undefined;
    if (cached?.role === role) return cached.summary;
    const summary =
      element.matches(role === 'user' ? USER_PREVIEW_SKIP : PREVIEW_SKIP) || hiddenByStyle(element)
        ? ''
        : role === 'user'
          ? this.extractTurnText(element)
          : this.extractAssistantText(element);
    if (live) this.previews.set(element, { role, summary });
    return summary;
  }

  private extractTurnText(element: HTMLElement): string {
    let alt = '';
    const text = messageText(element, USER_PREVIEW_SKIP, {
      skip: hiddenByStyle,
      replace(node) {
        if (!alt && node.localName === 'img') alt = node.getAttribute('alt') ?? '';
        return node.getAttribute(USER_LATEX_ORIGINAL_ATTRIBUTE);
      },
    });
    // An image-only prompt has no text. Use its first visible label.
    return normalizeTurnText(text) || normalizeTurnText(alt);
  }

  private extractAssistantText(element: HTMLElement): string {
    try {
      return normalizeTurnText(
        messageText(answerContent(element), ASSISTANT_PREVIEW_SKIP_SELECTOR, {
          skip: hiddenByStyle,
          limit: ASSISTANT_PREVIEW_CHAR_BUDGET,
        }),
      );
    } catch {
      return '';
    }
  }

  filterTopLevel(elements: Element[]): HTMLElement[] {
    return filterTopLevel(
      elements.filter((element): element is HTMLElement => element instanceof HTMLElement),
    );
  }
}

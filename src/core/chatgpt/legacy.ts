import { renderedCheck, isRendered, isRenderedNode } from '@/core/utils/renderedElements';

import { chatgptExportData } from './siteData';
import {
  findImageOnlyReply,
  generatedImagesOf,
  IMAGEGEN_SELECTOR,
  isChatGptThreadGenerating,
  USER_BUBBLE_SELECTOR,
} from './thread';

export type ChatGptTurnRole = 'user' | 'assistant' | 'unknown';

export interface ChatGptTurnContainer {
  /** 消息的稳定 id：当前 DOM 为 `<data-turn-key>:u|:a`，旧 DOM 为顶层容器的 UUID。 */
  id: string;

  /** 在完整顶层容器列表中的语义顺序，从 0 开始。 */
  sequence: number;

  /** 当前容器中已挂载内容推断出的角色。 */
  role: ChatGptTurnRole;

  /**
   * 放置选择框的元素：当前 DOM 为该消息的元素（可能已被虚拟列表卸载），
   * 旧 DOM 为顶层 [data-turn-id-container] 容器。
   */
  container: HTMLElement;

  /**
   * ChatGPT 渲染了该 turn 的外框，但其中没有任何消息（例如只产出了已不再展示的文件的回复）。
   * 仅由 materialize 在内容稳定为空后设置。
   */
  empty?: boolean;
}

// Export for ChatGPT's earlier thread DOM (`[data-turn-id-container]`). The
// current `[data-turn-key]` thread goes through `chatgptThreadExport.ts`.
const TURN_CONTAINER_SELECTOR = chatgptExportData['export.legacyContainer'];
// ChatGPT stores virtual-list bookkeeping roots in the same attribute as turns:
// `client-created-root` for a conversation started in this tab and
// `paginated-root:<conversation-id>` for one opened from history.
const NON_TURN_CONTAINER_ID = /-root(?::|$)/;
const TURN_FRAME_SELECTOR = chatgptExportData['export.legacyFrame'];
export const USER_MESSAGE_SELECTOR = chatgptExportData['export.legacyUser'];
export const ASSISTANT_MESSAGE_SELECTOR = chatgptExportData['export.legacyAssistant'];
export function resolveTurnRole(container: HTMLElement): ChatGptTurnRole {
  if (container.querySelector(USER_MESSAGE_SELECTOR)) {
    return 'user';
  }

  if (
    container.querySelector(ASSISTANT_MESSAGE_SELECTOR) ||
    container.querySelector(IMAGEGEN_SELECTOR)
  ) {
    return 'assistant';
  }

  return resolveTurnFrameRole(container);
}

export function findTurnFrame(container: HTMLElement): Element | null {
  return container.matches(TURN_FRAME_SELECTOR)
    ? container
    : container.querySelector(TURN_FRAME_SELECTOR);
}

/** ChatGPT labels the rendered turn frame (`section[data-turn]`) even when it holds no message. */
function resolveTurnFrameRole(container: HTMLElement): ChatGptTurnRole {
  const role = findTurnFrame(container)?.getAttribute('data-turn');
  return role === 'user' || role === 'assistant' ? role : 'unknown';
}

/**
 * 读取 ChatGPT 虚拟列表保留的顶层对话容器。
 *
 * 容器属性提供稳定身份和完整 DOM 顺序；内部消息 DOM 可能在离开视口时卸载，
 * 因而 role 可暂时为 unknown。
 */
export function chatgptCollectTurnContainers(
  root: ParentNode = document,
  rendered = renderedCheck(isRenderedNode),
): ChatGptTurnContainer[] {
  const turnsById = new Map<string, ChatGptTurnContainer>();

  for (const container of root.querySelectorAll<HTMLElement>(TURN_CONTAINER_SELECTOR)) {
    const id = container.getAttribute('data-turn-id-container')?.trim();
    if (!id || NON_TURN_CONTAINER_ID.test(id) || !rendered(container)) continue;

    const role = resolveTurnRole(container);
    const existing = turnsById.get(id);
    if (!existing) {
      // The first occurrence establishes ChatGPT's virtual-list order.
      turnsById.set(id, {
        id,
        sequence: turnsById.size,
        role,
        container,
      });
      continue;
    }

    // ChatGPT can briefly retain a duplicate container during virtual-list
    // reconciliation. Both nodes carry the same stable turn ID and represent
    // one message, so never emit a second record. Prefer the copy with mounted
    // content when the first occurrence is currently only an empty shell.
    if (existing.role === 'unknown' && role !== 'unknown') {
      turnsById.set(id, { ...existing, role, container });
    }
  }

  return Array.from(turnsById.values());
}

export { isChatGptThreadGenerating as isChatGptResponseGenerating };

export function promptBubble(container: Element): HTMLElement | null {
  const user = container.querySelector<HTMLElement>(USER_MESSAGE_SELECTOR);
  return user?.querySelector<HTMLElement>(USER_BUBBLE_SELECTOR) ?? user;
}

export function legacyBody(turn: ChatGptTurnContainer, rendered = isRendered): HTMLElement | null {
  const container = turn.container;
  if (turn.role === 'user') return promptBubble(container);
  if (turn.role === 'assistant')
    return (
      container.querySelector<HTMLElement>(ASSISTANT_MESSAGE_SELECTOR) ??
      findImageOnlyReply(container, generatedImagesOf(container, rendered))
    );
  return null;
}

import {
  chatgptCollectTurnContainers,
  isChatGptResponseGenerating,
  USER_MESSAGE_SELECTOR,
  ASSISTANT_MESSAGE_SELECTOR,
  findTurnFrame,
  resolveTurnRole,
} from '@/core/chatgpt/legacy';
import { IMAGEGEN_SELECTOR, generatedImagesOf } from '@/core/chatgpt/thread';
import type {
  ContentExtractor,
  ExtractedContent,
} from '@/features/export/services/DOMContentExtractor';

import { computeConversationFingerprint } from '../topNodePreload';
export { chatgptCollectTurnContainers, isChatGptResponseGenerating } from '@/core/chatgpt/legacy';
import { chatgptStreamingSelector } from '@/core/chatgpt/exportLocators';

import { assertActive, wait } from './chatgptShared';
import type { ChatGptTurnContainer, ChatGptTurnRole, ExportSelectionOptions } from './type';

const MATERIALIZATION_TIMEOUT_MS = 3000;
const MATERIALIZATION_POLL_MS = 80;
const MATERIALIZATION_IDLE_MS = 240;
const MATERIALIZATION_REPOSITION_MS = 160;

export function extractSiblingGeneratedImages(
  container: HTMLElement,
  assistantElement: HTMLElement,
  extractor: ContentExtractor,
): ExtractedContent | null {
  const siblingImages = generatedImagesOf(container).filter(
    (image) => !assistantElement.contains(image),
  );
  if (siblingImages.length === 0) return null;

  // ChatGPT can render generated-image cards beside (rather than inside) the
  // conventional assistant root. Extract only cloned image nodes so card
  // controls such as Edit/Share cannot leak into the exported response.
  const imageRoot = document.createElement('div');
  siblingImages.forEach((image) => imageRoot.appendChild(image.cloneNode(true)));
  return extractor.extractAssistantContent(imageRoot);
}

/*
  物化单条，确定角色
 */
function findTurnContainer(id: string): ChatGptTurnContainer | null {
  return chatgptCollectTurnContainers().find((turn) => turn.id === id) ?? null;
}

function hasUsableGeneratedImage(container: HTMLElement): boolean {
  return generatedImagesOf(container).length > 0;
}

function hasMountedContent(turn: ChatGptTurnContainer): boolean {
  if (turn.container.querySelector(IMAGEGEN_SELECTOR)) {
    // Image-generation cards mount their Edit/Share controls before the image.
    // Those labels are not exportable response content, so wait for a usable
    // image URL instead of snapshotting the placeholder card.
    if (hasUsableGeneratedImage(turn.container)) return true;
    const assistantRoot = turn.container.querySelector<HTMLElement>(ASSISTANT_MESSAGE_SELECTOR);
    return assistantRoot ? hasConventionalMountedContent(assistantRoot) : false;
  }

  const root =
    turn.role === 'user'
      ? turn.container.querySelector<HTMLElement>(USER_MESSAGE_SELECTOR)
      : turn.container.querySelector<HTMLElement>(ASSISTANT_MESSAGE_SELECTOR);
  return root ? hasConventionalMountedContent(root) : false;
}

function hasConventionalMountedContent(root: HTMLElement): boolean {
  return (
    (root.textContent?.trim().length ?? 0) > 0 ||
    root.querySelector('img, svg, canvas, pre, table, [data-math-source], [role="math"]') != null
  );
}

/**
 * A turn whose frame ChatGPT rendered but that holds no message root at all,
 * for example a response that only produced a file which is no longer shown.
 * Unlike an unmounted virtual shell, the frame proves ChatGPT already laid the
 * turn out, so waiting for content cannot succeed.
 */
function isRenderedWithoutMessage(turn: ChatGptTurnContainer): boolean {
  const { container } = turn;
  return (
    findTurnFrame(container) != null &&
    container.querySelector(
      `${USER_MESSAGE_SELECTOR},${ASSISTANT_MESSAGE_SELECTOR},${IMAGEGEN_SELECTOR}`,
    ) == null
  );
}

function isGeneratingTurn(turn: ChatGptTurnContainer): boolean {
  if (
    turn.container.matches(chatgptStreamingSelector(false, turn.container)) ||
    turn.container.querySelector(chatgptStreamingSelector(false, turn.container))
  ) {
    return true;
  }
  if (!isChatGptResponseGenerating()) return false;
  const ordered = chatgptCollectTurnContainers();
  return ordered.at(-1)?.id === turn.id && turn.role === 'assistant';
}

/**
 * Materialize a virtualized ChatGPT turn. Already-mounted, completed turns use
 * a zero-wait fast path; empty shells wait for a positive role/content signal.
 * A rendered turn that stays message-less through the idle window is returned
 * with `empty: true` instead of timing out.
 */
export async function materializeChatGptTurnContainer(
  turn: ChatGptTurnContainer,
  options: ExportSelectionOptions = {},
): Promise<ChatGptTurnContainer> {
  assertActive(options);
  let current = findTurnContainer(turn.id) ?? turn;
  current = { ...current, role: resolveTurnRole(current.container) };
  if (current.role !== 'unknown' && hasMountedContent(current) && !isGeneratingTurn(current)) {
    return current;
  }

  current.container.scrollIntoView({ block: 'center', behavior: 'auto' });

  const contentSelectors = [USER_MESSAGE_SELECTOR, ASSISTANT_MESSAGE_SELECTOR, IMAGEGEN_SELECTOR];
  const startedAt = Date.now();
  let lastPositionAt = startedAt;
  let stableSignature = '';
  let stableSince = 0;

  while (Date.now() - startedAt < MATERIALIZATION_TIMEOUT_MS) {
    assertActive(options);
    const latest = findTurnContainer(turn.id);
    if (latest) current = { ...latest, role: resolveTurnRole(latest.container) };

    const hasContent = current.role !== 'unknown' && hasMountedContent(current);
    const renderedEmpty =
      !hasContent && current.role !== 'unknown' && isRenderedWithoutMessage(current);
    if (
      !hasContent &&
      !renderedEmpty &&
      Date.now() - lastPositionAt >= MATERIALIZATION_REPOSITION_MS
    ) {
      const rect = current.container.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) {
        // ChatGPT reconciles estimated shell heights after nearby turns mount.
        // That layout shift can move the requested shell back out of view even
        // though the first scrollIntoView call succeeded, so re-anchor it.
        current.container.scrollIntoView({ block: 'center', behavior: 'auto' });
        lastPositionAt = Date.now();
      }
    }

    if ((hasContent || renderedEmpty) && !isGeneratingTurn(current)) {
      const fingerprint = computeConversationFingerprint(current.container, contentSelectors, 10);
      const signature = `${fingerprint.signature}:${fingerprint.count}`;
      if (signature !== stableSignature) {
        stableSignature = signature;
        stableSince = Date.now();
      } else if (Date.now() - stableSince >= MATERIALIZATION_IDLE_MS) {
        return renderedEmpty ? { ...current, empty: true } : current;
      }
    } else {
      stableSignature = '';
      stableSince = 0;
    }

    await wait(MATERIALIZATION_POLL_MS, options.signal);
  }

  if (isGeneratingTurn(current)) throw new Error('chatgpt_export_response_still_generating');
  throw new Error(`chatgpt_export_message_unavailable:${turn.id}`);
}

export function resolveSelectedContainers(
  selectedContainerIds: ReadonlySet<string>,
  allContainers: ChatGptTurnContainer[],
): ChatGptTurnContainer[] {
  const knownIds = new Set(allContainers.map((turn) => turn.id));
  const missingIds = Array.from(selectedContainerIds).filter((id) => !knownIds.has(id));
  if (missingIds.length > 0) {
    throw new Error(`chatgpt_export_messages_missing:${missingIds.join(',')}`);
  }
  return allContainers.filter((turn) => selectedContainerIds.has(turn.id));
}

type ScrollSnapshot = {
  readonly element: HTMLElement;
  readonly top: number;
  readonly left: number;
};

export function captureScrollState(container: HTMLElement | undefined): {
  readonly elements: ScrollSnapshot[];
  readonly windowX: number;
  readonly windowY: number;
} {
  const elements: ScrollSnapshot[] = [];
  for (let current = container?.parentElement ?? null; current; current = current.parentElement) {
    if (current.scrollHeight > current.clientHeight || current.scrollWidth > current.clientWidth) {
      elements.push({ element: current, top: current.scrollTop, left: current.scrollLeft });
    }
  }
  return { elements, windowX: window.scrollX, windowY: window.scrollY };
}

export function restoreScrollState(snapshot: ReturnType<typeof captureScrollState>): void {
  for (const { element, top, left } of snapshot.elements) {
    element.scrollTop = top;
    element.scrollLeft = left;
  }
  try {
    window.scrollTo(snapshot.windowX, snapshot.windowY);
  } catch {
    // jsdom and locked-down pages may not implement scrolling.
  }
}

export async function resolveChatGptSelectionRoles(
  selectedContainerIds: ReadonlySet<string>,
  options: ExportSelectionOptions = {},
): Promise<ReadonlyMap<string, ChatGptTurnRole>> {
  assertActive(options);
  const selectedContainers = resolveSelectedContainers(
    selectedContainerIds,
    chatgptCollectTurnContainers(),
  );
  const scrollState = captureScrollState(selectedContainers[0]?.container);
  const roles = new Map<string, ChatGptTurnRole>();
  try {
    for (const turn of selectedContainers) {
      assertActive(options);
      const resolved =
        turn.role === 'unknown' ? await materializeChatGptTurnContainer(turn, options) : turn;
      if (resolved.role === 'unknown') {
        throw new Error(`chatgpt_export_role_unavailable:${turn.id}`);
      }
      roles.set(turn.id, resolved.role);
    }
    return roles;
  } finally {
    restoreScrollState(scrollState);
  }
}

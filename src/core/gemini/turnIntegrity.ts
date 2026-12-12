import { filterTopLevel, sameItems } from '@/core/utils/array';
import { shouldSkipElement } from '@/core/utils/messageContent';

import { preservesGeminiContentFrames } from './content/frameProof';
import { getBundledGeminiSelectorView } from './selectors/bundle';
import type { GeminiTurnProfileKey, GeminiTurnView } from './selectors/types';
import { GEMINI_EXCHANGE_OWNER } from './turnOwners';

export interface GeminiTurnCollection {
  readonly root: HTMLElement;
  readonly users: readonly HTMLElement[];
  readonly assistants: readonly HTMLElement[];
}

const EXCLUDED =
  'deep-research-immersive-panel, model-thoughts, .thoughts-container, .thoughts-content';

/** Every explicit or queried turn excludes the same research and thought owners. */
export function isGeminiTurnMatch(element: Element): boolean {
  return !element.closest(EXCLUDED);
}

function isNonContent(element: Element): boolean {
  return (
    shouldSkipElement(element) ||
    element.matches(`${EXCLUDED}, message-actions, .message-actions, .gv-timestamp`)
  );
}

/** Remote host fallbacks must serialize only the content whose completeness was proved. */
export function stripGeminiTurnNonContent(root: HTMLElement): void {
  for (const element of root.querySelectorAll('*')) {
    if (isNonContent(element)) element.remove();
  }
}

function before(left: Node, right: Node): boolean {
  const position = left.compareDocumentPosition(right);
  return (
    !(position & Node.DOCUMENT_POSITION_DISCONNECTED) &&
    !!(position & Node.DOCUMENT_POSITION_FOLLOWING)
  );
}

function ordered(nodes: readonly HTMLElement[]): boolean {
  return nodes.every((node, index) => index === 0 || before(nodes[index - 1], node));
}

function hasContent(host: Node, excluded: readonly Node[] = []): boolean {
  if (excluded.includes(host)) return false;
  if (host instanceof Element) {
    // Timestamp labels are Voyager UI beside the prompt, not an omitted native content leaf.
    if (isNonContent(host)) return false;
    if (host.matches('img, canvas, svg, math')) return true;
  }
  if (host.nodeType === Node.TEXT_NODE && host.textContent?.trim()) return true;
  for (let child = host.firstChild; child; child = child.nextSibling) {
    if (hasContent(child, excluded)) return true;
  }
  return false;
}

/** One gate for remote turn readers: preserve the complete bundle or prove native ownership. */
export function acceptsGeminiTurnCollection(
  candidate: GeminiTurnCollection,
  bundled: GeminiTurnCollection,
): boolean {
  if (
    candidate.root !== bundled.root ||
    !ordered(candidate.users) ||
    !ordered(candidate.assistants)
  )
    return false;
  const sameUsers = sameItems(candidate.users, bundled.users);
  const sameAssistants = sameItems(candidate.assistants, bundled.assistants);
  if (sameUsers && sameAssistants) return true;
  if (candidate.users.length === 0) return false;
  if (bundled.users.length > 0 && !sameUsers) return false;
  if (bundled.assistants.length > 0 && !sameAssistants) return false;
  const users = filterTopLevel(candidate.users);
  const assistants = filterTopLevel(candidate.assistants);
  // Both lists are ordered. Every prompt except the last must have exactly
  // one reply, so only the reply at the same index can pass the entire proof.
  if (assistants.length > users.length || assistants.length < users.length - 1) return false;
  const containers = filterTopLevel(
    Array.from(candidate.root.querySelectorAll<HTMLElement>(GEMINI_EXCHANGE_OWNER)).filter(
      (container) => !container.closest(EXCLUDED),
    ),
  ).filter((container) => hasContent(container));
  if (users.length !== containers.length) return false;
  for (const [index, user] of users.entries()) {
    const owner = containers[index];
    if (owner === user || user.closest(GEMINI_EXCHANGE_OWNER) !== owner || !hasContent(user))
      return false;
    if (!preservesGeminiContentFrames(user, owner)) return false;
    const next = users[index + 1];
    const assistant = assistants[index];
    if (assistant) {
      // Gemini mounts an empty native response while pending or cancelled; the bundle already proves that host.
      if (
        !before(user, assistant) ||
        (next && !before(assistant, next)) ||
        assistant.closest(GEMINI_EXCHANGE_OWNER) !== owner ||
        (!sameAssistants && !hasContent(assistant))
      )
        return false;
      if (!preservesGeminiContentFrames(assistant, owner)) return false;
      if (hasContent(owner, [user, assistant])) return false;
    } else if (hasContent(owner, [user])) return false;
  }
  return true;
}

export function readGeminiTurnMatches(
  root: HTMLElement,
  selectors: readonly string[],
  hosts = false,
  accepts: (element: HTMLElement) => boolean = isGeminiTurnMatch,
): HTMLElement[] {
  if (hosts)
    return Array.from(root.querySelectorAll<HTMLElement>(selectors.join(','))).filter(accepts);
  if (selectors.length === 1)
    return filterTopLevel(Array.from(root.querySelectorAll<HTMLElement>(selectors[0]))).filter(
      accepts,
    );
  const matches = new Set<HTMLElement>();
  for (const selector of selectors) {
    for (const node of root.querySelectorAll<HTMLElement>(selector)) matches.add(node);
  }
  return filterTopLevel([...matches]).filter(accepts);
}

export function readGeminiTurnCollection(
  view: GeminiTurnView,
  doc: Document,
  hosts: boolean,
  userSelectors?: readonly string[],
): GeminiTurnCollection {
  const users = userSelectors ?? view.profiles[hosts ? 'turn.userWithHosts' : 'turn.user'];
  const root = doc.body;
  const specific = readGeminiTurnMatches(
    root,
    view.profiles[hosts ? 'turn.assistantWithHosts' : 'turn.assistant'],
    hosts,
  );
  return {
    root,
    users: readGeminiTurnMatches(root, users, hosts),
    assistants:
      specific.length || hosts
        ? specific
        : readGeminiTurnMatches(root, view.profiles['turn.assistantFallback']),
  };
}

/** All turn operations share this preflight; the bundled path performs no extra DOM reads. */
export function acceptsGeminiTurnView(
  view: GeminiTurnView,
  doc: Document = document,
  userSelectors?: readonly string[],
): boolean {
  const changed = (key: GeminiTurnProfileKey) => view.remoteKeys.has(key);
  const primary = (['turn.user', 'turn.assistant', 'turn.assistantFallback'] as const).some(
    changed,
  );
  const hosts = (['turn.userWithHosts', 'turn.assistantWithHosts'] as const).some(changed);
  if (!primary && !hosts) return true;
  const bundle = getBundledGeminiSelectorView();
  try {
    if (
      primary &&
      !acceptsGeminiTurnCollection(
        readGeminiTurnCollection(view, doc, false, userSelectors),
        readGeminiTurnCollection(bundle, doc, false),
      )
    )
      return false;
    return (
      !hosts ||
      acceptsGeminiTurnCollection(
        readGeminiTurnCollection(view, doc, true),
        readGeminiTurnCollection(bundle, doc, true),
      )
    );
  } catch {
    return false;
  }
}

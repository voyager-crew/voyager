import { filterTopLevel } from '@/core/utils/array';
import { renderedCheck, isRenderedNode, isDisplayedNode } from '@/core/utils/renderedElements';

import { resolveGeminiConversationRoot } from './content/conversation';
import { acceptsGeminiContentCollection } from './content/reads';
import {
  geminiAssistantTurnSelectors,
  geminiUserTurnSelectors,
  readGeminiPromptPreferences,
} from './promptSelectors';
import {
  GEMINI_TURN_PROFILE_KEYS,
  getBundledGeminiSelectorView,
  getGeminiSelectorView,
  type GeminiTurnView,
} from './selectors';
import {
  acceptsGeminiTurnCollection,
  acceptsGeminiTurnView,
  readGeminiTurnMatches,
} from './turnIntegrity';
import { GEMINI_TURN_HOSTS, GEMINI_USER_TURN_HOSTS } from './turnOwners';
import { isGeminiPromptLine, isGeminiTranscriptTurn } from './turnOwnership';
import { indexGeminiReplies } from './turnPairs';

export interface GeminiConversationTurns {
  readonly root: HTMLElement;
  readonly view: GeminiTurnView;
  readonly userSelector: string;
  readonly assistantSelector: string;
  readonly users: HTMLElement[];
  readonly assistants: HTMLElement[];
  readonly replies: ReadonlyMap<HTMLElement, HTMLElement>;
}

/** Visibility caches expire at the end of a synchronous mounted-window read.
 * No message content, composer or account information is needed for discovery. */
export function createGeminiMountedRead(allowPromptLine = false, checkNode = isRenderedNode) {
  const visible = renderedCheck(checkNode);
  const accepts = (node: HTMLElement) =>
    (visible(node) ||
      (allowPromptLine &&
        node.getAttribute('aria-hidden') === 'true' &&
        isGeminiPromptLine(node) &&
        isDisplayedNode(node) &&
        !!node.parentElement &&
        visible(node.parentElement))) &&
    isGeminiTranscriptTurn(node);
  const first = (root: HTMLElement, selector: string) => {
    const candidate = root.querySelector<HTMLElement>(selector);
    if (!candidate || accepts(candidate)) return candidate;
    return Array.from(root.querySelectorAll<HTMLElement>(selector)).find(accepts) ?? null;
  };
  return {
    accepts,
    first,
    root: (selectors: readonly string[], doc: Document = document) =>
      resolveGeminiConversationRoot(selectors, doc, accepts),
    prompts: (root: HTMLElement, selector: string) =>
      Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(accepts),
  };
}

/** Discover visible outer hosts. A user bubble and a response body can both
 * contain nested lookalikes, and neither constitutes a second message. */
export function readGeminiMessageHosts(doc: Document) {
  const online = getGeminiSelectorView();
  const view = acceptsGeminiTurnView(online, doc) ? online : getBundledGeminiSelectorView();
  const users = [GEMINI_USER_TURN_HOSTS, ...view.profiles['turn.userWithHosts']];
  const mounted = createGeminiMountedRead();
  const root = mounted.root(users, doc);
  const read = (selectors: readonly string[]) => {
    const raw = readGeminiTurnMatches(
      root,
      selectors,
      true,
      (node) => !node.parentElement?.closest(GEMINI_TURN_HOSTS) && mounted.accepts(node),
    );
    const hosts = raw.filter((node) => node.matches(GEMINI_TURN_HOSTS));
    return filterTopLevel(hosts.length ? hosts : raw);
  };
  return { root, users: read(users), assistants: read(view.profiles['turn.assistantWithHosts']) };
}

/** Content consumers keep bubble elements, including mounted offscreen turns.
 * Selector priority is significant for highlights. Exports query in DOM order. */
export function readGeminiContentTurns(
  view: GeminiTurnView,
  doc: Document,
  order: 'document' | 'profile' = 'document',
): GeminiConversationTurns {
  const userSelectors = geminiUserTurnSelectors(view, readGeminiPromptPreferences(doc));
  const mounted = createGeminiMountedRead();
  const root = mounted.root(userSelectors, doc);
  const userSelector = userSelectors.join(',');
  const assistantSelector = geminiAssistantTurnSelectors(view).join(',');
  const users = readGeminiTurnMatches(
    root,
    order === 'profile' ? userSelectors : [userSelector],
    false,
    mounted.accepts,
  );
  // Highlights are restored inside folded responses too. Their marker is
  // published separately, only once the mark becomes visible.
  const readAnswers = (selectors: readonly string[]) =>
    readGeminiTurnMatches(
      root,
      selectors,
      false,
      order === 'profile' ? isGeminiTranscriptTurn : mounted.accepts,
    );
  const assistants = readAnswers(
    order === 'profile' ? view.profiles['turn.assistant'] : [assistantSelector],
  );
  if (!assistants.length && order === 'profile')
    assistants.push(...readAnswers(view.profiles['turn.assistantFallback']));
  const { replies } = indexGeminiReplies(users, assistants);
  return { root, view, userSelector, assistantSelector, users, assistants, replies };
}

/** Validate an entire read before export or fork is allowed to mark any live nodes. */
export function resolveGeminiContentOperation<T>(
  doc: Document,
  read: (turns: GeminiConversationTurns) => T,
  isUsable: (value: T) => boolean,
): T {
  const view = getGeminiSelectorView();
  const bundle = getBundledGeminiSelectorView();
  const relevant = [...GEMINI_TURN_PROFILE_KEYS, 'content.answer', 'content.userLines'] as const;
  const bundled = readGeminiContentTurns(bundle, doc);
  if (!relevant.some((key) => view.remoteKeys.has(key))) return read(bundled);
  try {
    const candidate = readGeminiContentTurns(view, doc);
    if (
      acceptsGeminiTurnCollection(candidate, bundled) &&
      acceptsGeminiContentCollection(candidate.users, candidate.assistants, view)
    ) {
      const result = read(candidate);
      if (isUsable(result)) return result;
    }
  } catch {
    // Fall back as one operation. Mixing roots or ordering can move a stored id to another turn.
  }
  return read(bundled);
}

import {
  GEMINI_EXCHANGE_OWNER,
  GEMINI_REACT_EXCHANGE_OWNER,
  GEMINI_REACT_REPLY_HOST,
  GEMINI_REACT_USER_TURN_HOST,
} from './turnOwners';

export const REACT_TURN_ID_ATTRIBUTE = 'data-model-response-turn-id';

/** Virtualized messages may have different offset parents. A reply belongs to the
 * preceding prompt, and a disconnected or skipped prompt must never inherit one. */
export function findFirstElementBetweenTurns(
  current: HTMLElement,
  next: HTMLElement | undefined,
  candidates: readonly HTMLElement[],
): HTMLElement | null {
  const before = (a: Node, b: Node) => {
    const position = a.compareDocumentPosition(b);
    return (
      !(position & Node.DOCUMENT_POSITION_DISCONNECTED) &&
      Boolean(position & Node.DOCUMENT_POSITION_FOLLOWING)
    );
  };
  return candidates.find((item) => before(current, item) && (!next || before(item, next))) ?? null;
}

/** A React article may contain a whole conversation. Index the original host
 * sections in order once per read, never across mutations or tab navigation. */
function indexArticle(article: Element): Map<Element, HTMLElement[]> {
  const pairs = new Map<Element, HTMLElement[]>();
  let replies: HTMLElement[] | undefined;
  const hosts = GEMINI_REACT_USER_TURN_HOST + ', ' + GEMINI_REACT_REPLY_HOST;
  for (const host of article.querySelectorAll<HTMLElement>(hosts)) {
    if (host.closest(GEMINI_REACT_EXCHANGE_OWNER) !== article || host.parentElement?.closest(hosts))
      continue;
    if (host.matches(GEMINI_REACT_USER_TURN_HOST)) {
      replies = [];
      pairs.set(host, replies);
    } else {
      replies?.push(host);
    }
  }
  return pairs;
}

export function createReactTurnReader() {
  const articles = new Map<Element, ReturnType<typeof indexArticle>>();
  return (element: Element): readonly HTMLElement[] | null => {
    const article = element.closest(GEMINI_REACT_EXCHANGE_OWNER);
    if (!article) return null;
    let prompt = element.closest(GEMINI_REACT_USER_TURN_HOST);
    if (!prompt) {
      const children = element.querySelectorAll(GEMINI_REACT_USER_TURN_HOST);
      if (children.length !== 1) return [];
      prompt = children[0];
    }
    let pairs = articles.get(article);
    if (!pairs) {
      pairs = indexArticle(article);
      articles.set(article, pairs);
    }
    return pairs.get(prompt) ?? [];
  };
}

/** The prompt whose replies include `reply`, paired as `createReactTurnReader` pairs them. */
export function findReactPrompt(
  reply: HTMLElement,
  readReplies = createReactTurnReader(),
): HTMLElement | null {
  const prompts = reply
    .closest(GEMINI_REACT_EXCHANGE_OWNER)
    ?.querySelectorAll<HTMLElement>(GEMINI_REACT_USER_TURN_HOST);
  return Array.from(prompts ?? []).find((prompt) => readReplies(prompt)?.includes(reply)) ?? null;
}

export function readReactReplyIds(
  element: Element | null | undefined,
  readReplies = createReactTurnReader(),
): Set<string> | null {
  if (!element) return null;
  const replies = readReplies(element);
  if (!replies) return null;
  const ids = new Set<string>();
  for (const host of replies) {
    for (const node of [host, ...host.querySelectorAll('[' + REACT_TURN_ID_ATTRIBUTE + ']')]) {
      const id = node.getAttribute(REACT_TURN_ID_ATTRIBUTE);
      if (id !== null) ids.add(id.trim());
    }
  }
  return ids;
}

/**
 * Map already accepted assistant elements to their React hosts once per operation.
 * A known prompt with no reply must not fall through to an adjacent article.
 * Non-React markup retains the caller's usual DOM-order fallback.
 */
type ReactReplyMatch = { kind: 'other' } | { kind: 'react'; reply: HTMLElement | null };

export function createReactReplyLookup(assistants: readonly HTMLElement[]) {
  const read = createReactTurnReader();
  const byHost = new Map<Element, HTMLElement>();
  for (const candidate of assistants) {
    const host = candidate.closest(GEMINI_REACT_REPLY_HOST);
    if (host && !byHost.has(host)) byHost.set(host, candidate);
  }
  return (prompt: HTMLElement): ReactReplyMatch => {
    const replies = read(prompt);
    if (!replies) return { kind: 'other' };
    for (const host of replies) {
      const reply = byHost.get(host);
      if (reply) return { kind: 'react', reply };
    }
    return { kind: 'react', reply: null };
  };
}

function compareHosts(left: HTMLElement, right: HTMLElement): number {
  const position = left.compareDocumentPosition(right);
  if (left === right || position & Node.DOCUMENT_POSITION_DISCONNECTED) return 0;
  return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/** Merge the two DOM scans without sorting. A switch of sides already proves
 * the next item follows the previous one. Only consecutive items from the
 * same side need checking for profile priority or mixed-selector reordering. */
function mergeHosts(users: readonly HTMLElement[], assistants: readonly HTMLElement[]) {
  const ordered: HTMLElement[] = [];
  let previousUser: boolean | undefined;
  let u = 0;
  let a = 0;
  while (u < users.length || a < assistants.length) {
    const user =
      a === assistants.length || (u < users.length && compareHosts(users[u], assistants[a]) <= 0);
    const host = user ? users[u++] : assistants[a++];
    if (user === previousUser && compareHosts(ordered[ordered.length - 1], host) > 0)
      return [...users, ...assistants].sort(compareHosts);
    ordered.push(host);
    previousUser = user;
  }
  return ordered;
}

export function indexGeminiReplies(
  users: readonly HTMLElement[],
  assistants: readonly HTMLElement[],
) {
  const ordered = mergeHosts(users, assistants);
  const prompts = new Set(users);
  const replies = new Map<HTMLElement, HTMLElement>();
  const owners = new Map<HTMLElement, HTMLElement>();
  const react = createReactTurnReader();
  let prompt: HTMLElement | undefined;
  let nativeReplies: ReadonlySet<Element> | null = null;
  for (const host of ordered) {
    if (prompts.has(host)) {
      prompt = host;
      const sections = react(prompt);
      nativeReplies = sections ? new Set(sections) : null;
      continue;
    }
    if (!prompt || prompt.getRootNode() !== host.getRootNode() || prompt.contains(host)) continue;
    if (nativeReplies) {
      const section = host.closest<HTMLElement>(GEMINI_REACT_REPLY_HOST);
      if (!section || !nativeReplies.has(section)) continue;
    } else if (prompt.closest(GEMINI_EXCHANGE_OWNER) !== host.closest(GEMINI_EXCHANGE_OWNER)) {
      continue;
    }
    owners.set(host, prompt);
    if (!replies.has(prompt)) replies.set(prompt, host);
  }
  return { ordered, replies, owners, prompts };
}

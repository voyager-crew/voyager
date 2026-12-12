import { filterTopLevel } from '@/core/utils/array';
import { isDisplayedNode, renderedCheck, queryAll } from '@/core/utils/renderedElements';

import type { ConversationMessage } from './reader';

type Role = ConversationMessage['role'];

interface MountedQuery {
  readonly root: ParentNode;
  readonly user: string;
  readonly assistant?: string;
  /** When the host marks one exchange, an orphan in a different exchange has no mounted prompt. */
  readonly exchange?: string;
  readonly readKey?: (host: HTMLElement, role: Role) => string | null;
  readonly rendered?: (element: Element) => boolean;
}

function pair(
  hosts: HTMLElement[],
  { user, assistant, exchange, readKey }: MountedQuery,
): ConversationMessage[] {
  let prompt: HTMLElement | null = null;
  const messages: ConversationMessage[] = [];
  for (const host of filterTopLevel(hosts)) {
    if (!assistant || host.matches(user)) {
      prompt = host;
      messages.push({ role: 'user', host, key: readKey?.(host, 'user') ?? null });
    } else {
      const owner =
        exchange && prompt && host.closest(exchange) !== prompt.closest(exchange) ? null : prompt;
      messages.push({
        role: 'assistant',
        host,
        prompt: owner,
        key: readKey?.(host, 'assistant') ?? null,
      });
    }
  }
  return messages;
}

/**
 * Read users, answers and (optionally) scheduled runs in one traversal.
 * A run can be nested in an answer, so deduplicate each projection separately.
 */
export function readMountedWindow(query: MountedQuery, runSelector?: string) {
  const { root, user, assistant, rendered = renderedCheck() } = query;
  if (!user) return { messages: [], runs: [] };
  const separate = !!runSelector && runSelector !== assistant;
  const selector = [user, assistant, separate && runSelector].filter(Boolean).join(', ');
  const hosts = queryAll<HTMLElement>(root, selector).filter(
    (host) =>
      rendered(host) && !host.closest('[data-gv-component], [data-gv-layer], [data-gv-plugin]'),
  );
  // Some selector engines group complex :has() results by selector instead of DOM order.
  const follows = (a: Node, b: Node) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
  if (hosts.some((host, index) => index > 0 && !follows(hosts[index - 1], host))) {
    hosts.sort((a, b) => (a === b ? 0 : follows(a, b) ? -1 : 1));
  }
  if (!separate) {
    const messages = pair(hosts, query);
    return { messages, runs: messages };
  }
  const project = (role?: string) =>
    hosts.filter((node) => node.matches(user) || (!!role && node.matches(role)));
  return {
    messages: pair(project(assistant), query),
    runs: pair(project(runSelector), { ...query, assistant: runSelector }),
  };
}

export function readMountedMessages(query: MountedQuery): ConversationMessage[] {
  return readMountedWindow(query).messages;
}

/**
 * A modal can mask its visible sibling from assistive technology. Only allow
 * that marked app wrapper for conversation reads. Interactive controls still
 * require ordinary strict visibility.
 */
export function conversationVisibility() {
  return renderedCheck((node) => {
    if (node.getAttribute('aria-hidden') === 'true') {
      const modalSibling =
        node.parentElement === node.ownerDocument.body &&
        node.getAttribute('data-aria-hidden') === 'true';
      if (!modalSibling) return false;
    }
    return isDisplayedNode(node);
  });
}

/** A cached thread may precede the current one. Never choose a hidden scroller. */
export function renderedRoot(doc: ParentNode, selector: string | undefined): HTMLElement | null {
  if (!selector) return null;
  try {
    const first = doc.querySelector<HTMLElement>(selector);
    if (!first) return null;
    const rendered = conversationVisibility();
    return rendered(first) ? first : (queryAll<HTMLElement>(doc, selector).find(rendered) ?? null);
  } catch {
    return null;
  }
}

/** Entries belong to a single observer. A virtualizer may edit a card while
 * detached, so a reinserted host also needs a fresh read. */
export function invalidateMounted(
  cache: WeakMap<HTMLElement, unknown>,
  records: readonly MutationRecord[],
  selector: string,
): void {
  for (const record of records) {
    let node = record.target instanceof HTMLElement ? record.target : record.target.parentElement;
    while (node && !cache.delete(node)) node = node.parentElement;
    if (node || record.type !== 'childList') continue;
    for (const added of record.addedNodes) {
      if (!(added instanceof HTMLElement) || cache.delete(added) || !added.firstElementChild)
        continue;
      for (const host of queryAll<HTMLElement>(added, selector)) cache.delete(host);
    }
  }
}

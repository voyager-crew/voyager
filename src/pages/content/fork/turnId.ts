import {
  GEMINI_REACT_EXCHANGE_OWNER,
  GEMINI_REACT_REPLY_HOST,
  GEMINI_REACT_USER_TURN_HOST,
} from '@/core/gemini/turnOwners';

const USER_TURN_ID_RE = /^u-(\d+)(?:(?:-|~c).+)?$/;
const SERVER_RESPONSE_ID_RE = /^r_([0-9a-f]{8,})$/i;
const SERVER_CONTAINER_ID_RE = /^[0-9a-f]{8,}$/i;
const SERVER_TURN_ID_RE = /^s-([0-9a-f]{8,})$/i;
/** Gemini's own id for a React-frontend reply, set on a node inside its `model-response` (#1113). */
export const REACT_TURN_ID_ATTRIBUTE = 'data-model-response-turn-id';

export function makeStableTurnId(index: number): string {
  return `u-${Math.max(0, index)}`;
}

export function makeServerTurnId(responseId: string): string | null {
  const trimmed = responseId.trim();
  const responseMatch = SERVER_RESPONSE_ID_RE.exec(trimmed);
  if (responseMatch) return `s-${responseMatch[1].toLowerCase()}`;
  if (SERVER_CONTAINER_ID_RE.test(trimmed)) return `s-${trimmed.toLowerCase()}`;
  return null;
}

/** The server-derived id for a turn element, or null when Gemini exposes none. */
export function readServerTurnId(el: Element | null | undefined): string | null {
  // The React frontend's `data-model-response-turn-id` has no known value format yet, so its
  // turns keep positional ids rather than risk an id that cannot round-trip (#1113). Timestamps
  // key those turns by `readReactTurnKey` instead.
  if (!el || typeof el.closest !== 'function') return null;
  const container = el.closest('.conversation-container');
  return makeServerTurnId((container as HTMLElement | null)?.id ?? '');
}

/**
 * The reply ids that answer a React-frontend prompt: those on the reply sections after the prompt
 * and before the next prompt, in document order. One `article` can hold the whole chat (the
 * reporter's 2.4.0 diagnostics in #1113 showed two prompts and two reply ids in one article), so
 * the article alone cannot pair a prompt with its reply. Null when `el` is not inside a prompt in
 * an article of the chat scrollport.
 */
export function readReactReplyIds(el: Element | null | undefined): Set<string> | null {
  if (!el || typeof el.closest !== 'function') return null;
  const article = el.closest(GEMINI_REACT_EXCHANGE_OWNER);
  const prompt =
    el.closest(GEMINI_REACT_USER_TURN_HOST) ??
    (el.querySelectorAll(GEMINI_REACT_USER_TURN_HOST).length === 1
      ? el.querySelector(GEMINI_REACT_USER_TURN_HOST)
      : null);
  if (!article || !prompt || !article.contains(prompt)) return null;
  const hosts = Array.from(
    article.querySelectorAll(`${GEMINI_REACT_USER_TURN_HOST}, ${GEMINI_REACT_REPLY_HOST}`),
  );
  const start = hosts.indexOf(prompt);
  if (start < 0) return null;
  const ids = new Set<string>();
  for (const host of hosts.slice(start + 1)) {
    if (host.matches(GEMINI_REACT_USER_TURN_HOST)) break;
    for (const node of [
      host,
      ...Array.from(host.querySelectorAll(`[${REACT_TURN_ID_ATTRIBUTE}]`)),
    ]) {
      const id = node.getAttribute(REACT_TURN_ID_ATTRIBUTE);
      if (id !== null) ids.add(id.trim());
    }
  }
  return ids;
}

/**
 * A per-turn key for a React-frontend user prompt, from the turn id Gemini gives its reply: a value
 * in the response-id format becomes the `s-` id history uses, any other value is kept as
 * `rt-<value>`. Null unless the prompt's reply carries exactly one id, so a key never names another
 * turn. Timestamps alone key by it; timeline ids are unchanged.
 */
export function readReactTurnKey(el: Element | null | undefined): string | null {
  const ids = readReactReplyIds(el);
  if (!ids || ids.size !== 1) return null;
  const [id] = ids;
  if (!id) return null;
  return makeServerTurnId(id) ?? `rt-${id}`;
}

export function isServerTurnId(turnId: string): boolean {
  return SERVER_TURN_ID_RE.test(turnId.trim());
}

/** Server-derived id when Gemini exposes one, positional id otherwise. */
export function makeTurnId(el: Element | null | undefined, index: number): string {
  return readServerTurnId(el) ?? makeStableTurnId(index);
}

/** Index encoded by a legacy positional id, including its historical suffixes. */
export function getLegacyTurnIndex(turnId: string): number | null {
  const match = USER_TURN_ID_RE.exec(turnId.trim());
  if (!match) return null;
  const index = Number(match[1]);
  return Number.isSafeInteger(index) ? index : null;
}

export function normalizeTurnId(turnId: string): string {
  const trimmed = turnId.trim();
  const match = USER_TURN_ID_RE.exec(trimmed);
  if (!match) return trimmed;
  return `u-${match[1]}`;
}

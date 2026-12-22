import { createReactTurnReader, readReactReplyIds } from '@/core/gemini/turnPairs';

const USER_TURN_ID_RE = /^u-(\d+)(?:(?:-|~c).+)?$/;
const SERVER_RESPONSE_ID_RE = /^r_([0-9a-f]{8,})$/i;
const SERVER_CONTAINER_ID_RE = /^[0-9a-f]{8,}$/i;
const SERVER_TURN_ID_RE = /^s-([0-9a-f]{8,})$/i;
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

/**
 * The server-derived id for a turn element, or null when Gemini exposes none: the Angular
 * container's id, or on the React frontend the response id on the prompt's reply (#1113), which a
 * streaming reply may not have yet. Pass one `readReplies` across a loop to index a long chat once.
 */
export function readServerTurnId(
  el: Element | null | undefined,
  readReplies?: ReturnType<typeof createReactTurnReader>,
): string | null {
  if (!el || typeof el.closest !== 'function') return null;
  const container = el.closest('.conversation-container');
  if (container) return makeServerTurnId(container.id);
  const key = readReactTurnKey(el, readReplies);
  return key && isServerTurnId(key) ? key : null;
}

/**
 * A per-turn key for a React-frontend user prompt, from the turn id Gemini gives its reply: a value
 * in the response-id format becomes the `s-` id history uses, any other value is kept as
 * `rt-<value>`. Null unless the prompt's reply carries exactly one id, so a key never names another
 * turn. Timestamps key by either form; every other feature takes only the `s-` one.
 */
export function readReactTurnKey(
  el: Element | null | undefined,
  readReplies = createReactTurnReader(),
): string | null {
  const ids = readReactReplyIds(el, readReplies);
  if (!ids || ids.size !== 1) return null;
  const [id] = ids;
  if (!id) return null;
  return makeServerTurnId(id) ?? `rt-${id}`;
}

export function isServerTurnId(turnId: string): boolean {
  return SERVER_TURN_ID_RE.test(turnId.trim());
}

/** Server-derived id when Gemini exposes one, positional id otherwise. */
export function makeTurnId(
  el: Element | null | undefined,
  index: number,
  readReplies?: ReturnType<typeof createReactTurnReader>,
): string {
  return readServerTurnId(el, readReplies) ?? makeStableTurnId(index);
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

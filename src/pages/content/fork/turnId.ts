import { GEMINI_REACT_EXCHANGE_OWNER, GEMINI_REACT_USER_TURN_HOST } from '@/core/gemini/turnOwners';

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
 * A per-turn key for a React-frontend user prompt, from the turn id Gemini gives the reply in the
 * same exchange `article`: a value in the response-id format becomes the `s-` id history uses, any
 * other value is kept as `rt-<value>`. Null unless the exchange holds exactly one prompt and one id,
 * so a key never names another turn. Timestamps alone key by it; timeline ids are unchanged.
 */
export function readReactTurnKey(el: Element | null | undefined): string | null {
  if (!el || typeof el.closest !== 'function') return null;
  const exchange = el.closest(GEMINI_REACT_EXCHANGE_OWNER);
  if (!exchange || exchange.querySelectorAll(GEMINI_REACT_USER_TURN_HOST).length !== 1) return null;
  const ids = new Set(
    Array.from(exchange.querySelectorAll(`[${REACT_TURN_ID_ATTRIBUTE}]`), (node) =>
      (node.getAttribute(REACT_TURN_ID_ATTRIBUTE) ?? '').trim(),
    ),
  );
  if (ids.size !== 1) return null;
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

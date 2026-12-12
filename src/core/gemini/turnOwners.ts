/**
 * Packaged native owners of one Gemini exchange and its turns, for both frontends Google serves:
 * the Angular app (`.conversation-container`, `user-query`, `model-response`) and the React rewrite
 * rolled out to some accounts (#1113), where the turns sit in an `article` in the chat scrollport.
 * One article can hold every exchange of a chat, so on React it bounds a chat, not one exchange.
 * Proofs read these, never downloaded locators, so a remote fix for either UI meets the same bar.
 */
export const GEMINI_REACT_EXCHANGE_OWNER = '[data-chat-scrollport] article';
export const GEMINI_EXCHANGE_OWNER = `.conversation-container, ${GEMINI_REACT_EXCHANGE_OWNER}`;

/** The React rewrite's host of an original user prompt. */
export const GEMINI_REACT_USER_TURN_HOST = 'section[data-test-id="user-query"]';
/** The React rewrite's host of a reply. */
export const GEMINI_REACT_REPLY_HOST = 'section[data-test-id="model-response"]';
/** The host of each original user prompt. */
export const GEMINI_USER_TURN_HOSTS = `user-query, ${GEMINI_REACT_USER_TURN_HOST}`;

export const GEMINI_ASSISTANT_TURN_HOSTS = `model-response, ${GEMINI_REACT_REPLY_HOST}`;

/** Turn hosts: a candidate crossing one of these belongs to another turn. */
export const GEMINI_TURN_HOSTS = `${GEMINI_ASSISTANT_TURN_HOSTS}, ${GEMINI_USER_TURN_HOSTS}`;

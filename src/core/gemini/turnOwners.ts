/**
 * Packaged native owners of one Gemini exchange and its turns, for both frontends Google serves:
 * the Angular app (`.conversation-container`, `user-query`, `model-response`) and the React rewrite
 * rolled out to some accounts (#1113), where each exchange is an `article` in the chat scrollport.
 * Proofs read these, never downloaded locators, so a remote fix for either UI meets the same bar.
 */
export const GEMINI_REACT_EXCHANGE_OWNER = '[data-chat-scrollport] article';
export const GEMINI_EXCHANGE_OWNER = `.conversation-container, ${GEMINI_REACT_EXCHANGE_OWNER}`;

/** The React rewrite's host of an original user prompt. */
export const GEMINI_REACT_USER_TURN_HOST = 'section[data-test-id="user-query"]';
/** The host of each original user prompt. */
export const GEMINI_USER_TURN_HOSTS = `user-query, ${GEMINI_REACT_USER_TURN_HOST}`;

/** Turn hosts: a candidate crossing one of these belongs to another turn. */
export const GEMINI_TURN_HOSTS = `model-response, section[data-test-id="model-response"], ${GEMINI_USER_TURN_HOSTS}`;

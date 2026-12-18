/**
 * The prompt `composer.send` last confirmed in this tab. Gemini re-renders a new chat's
 * turns when it gets its id, and the person can open another chat at any time, so a turn
 * key alone can point at another prompt: `turns.waitReply` and `turns.read` check the
 * prompt text too, and find the prompt again by its text after a re-render.
 */
import type { ConversationMessage } from '@/core/conversation/reader';
import {
  readVerifiedGeminiSentLines,
  USER_TEXT_ATTACHMENT_PREVIEW,
} from '@/features/timeline/userTextProof';

import { normalizeForCompare } from '../shared/domUtils';

/**
 * What was sent and where: the user turn just before it when the send was confirmed, by
 * element and native key. History hydrates above, so a count from the top would shift.
 */
export interface GeminiSentPrompt {
  readonly text: string;
  readonly before: { readonly host: HTMLElement; readonly key: string | null } | null;
  /** The user turn `composer.send` confirmed; a re-render replaces it. */
  readonly host?: HTMLElement | null;
}

interface SentRecord extends GeminiSentPrompt {
  readonly userKey: string;
  replyKey: string | null;
}

let sent: SentRecord | null = null;

export function noteGeminiSentPrompt(
  userKey: string,
  text: string,
  before: GeminiSentPrompt['before'],
  host: HTMLElement | null = null,
): void {
  sent = { userKey, text, before, host, replyKey: null };
}

/** The reply key `turns.waitReply` handed back for the prompt sent as `userKey`. */
export function noteGeminiSentReply(userKey: string, replyKey: string): void {
  if (sent?.userKey === userKey) sent.replyKey = replyKey;
}

export function forgetGeminiSentPrompt(): void {
  sent = null;
}

/** The prompt sent as `userKey`, or null when this tab did not send it. */
export function readGeminiSentPrompt(userKey: string): GeminiSentPrompt | null {
  return sent?.userKey === userKey
    ? { text: sent.text, before: sent.before, host: sent.host }
    : null;
}

/** The prompt whose reply was handed back as `replyKey`, or null. */
export function readGeminiSentPromptForReply(replyKey: string): GeminiSentPrompt | null {
  return sent?.replyKey === replyKey
    ? { text: sent.text, before: sent.before, host: sent.host }
    : null;
}

const SPEAKER_LABEL = /^(?:你说|You said)\s*/;

function readAuthoredText(turn: HTMLElement): string {
  const excluded = [
    USER_TEXT_ATTACHMENT_PREVIEW,
    'button',
    '[role="button"]',
    'mat-icon',
    'svg',
    'input',
    'textarea',
    '[aria-hidden="true"]',
    '.cdk-visually-hidden',
  ].join(', ');
  const isExcludedDescendant = (root: HTMLElement, el: Element | null): boolean => {
    for (let cur: Element | null = el; cur && cur !== root; cur = cur.parentElement) {
      if (cur.matches(excluded)) return true;
    }
    return false;
  };
  const readText = (root: HTMLElement) => {
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!isExcludedDescendant(root, node.parentElement)) text += node.textContent ?? '';
    }
    return text;
  };
  const lines = readVerifiedGeminiSentLines(turn);
  return normalizeForCompare(lines.length ? lines.map(readText).join(' ') : readText(turn));
}

/** Confirm authored content only, including when Gemini has no native text wrapper. */
export function isGeminiSentPrompt(turn: HTMLElement, wanted: string): boolean {
  const text = readAuthoredText(turn);
  if (text === wanted) return true;
  // Some Gemini turns include the speaker label directly in the rendered text node/wrapper.
  const withoutSpeaker = text.replace(SPEAKER_LABEL, '');
  return withoutSpeaker !== text && withoutSpeaker === wanted;
}

/** A user turn's authored text without Gemini's speaker label: what the person typed. */
export function readGeminiAuthoredText(turn: HTMLElement): string {
  return readAuthoredText(turn).replace(SPEAKER_LABEL, '');
}

/** The first user index the sent prompt can be at: after the turn that preceded it. */
function sentFrom(users: readonly ConversationMessage[], prompt: GeminiSentPrompt): number {
  const before = prompt.before;
  if (!before) return 0;
  let at = users.findIndex((turn) => turn.host === before.host);
  if (at < 0 && before.key) at = users.findIndex((turn) => turn.key === before.key);
  return at + 1;
}

/**
 * The sent prompt's user turn: the latest one with its text after the turn that preceded
 * it. History hydrates above, so a match before that is an older prompt with the same text.
 */
export function findGeminiSentUser(
  messages: readonly ConversationMessage[],
  prompt: GeminiSentPrompt,
): HTMLElement | null {
  const users = messages.filter((turn) => turn.role === 'user');
  // The very turn the send confirmed, while Gemini has not replaced it.
  const confirmed = users.find((turn) => turn.host === prompt.host);
  if (confirmed) return confirmed.host;
  for (let i = users.length - 1; i >= sentFrom(users, prompt); i--) {
    if (isGeminiSentPrompt(users[i].host, prompt.text)) return users[i].host;
  }
  return null;
}

/** `user` is the sent prompt: its text, after the turn that preceded it. */
export function isGeminiSentUser(
  messages: readonly ConversationMessage[],
  user: HTMLElement,
  prompt: GeminiSentPrompt,
): boolean {
  const users = messages.filter((turn) => turn.role === 'user');
  if (prompt.host && users.some((turn) => turn.host === prompt.host)) return user === prompt.host;
  const index = users.findIndex((t) => t.host === user);
  return index >= sentFrom(users, prompt) && isGeminiSentPrompt(user, prompt.text);
}

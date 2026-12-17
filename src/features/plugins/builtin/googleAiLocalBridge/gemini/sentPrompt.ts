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

interface SentPrompt {
  readonly userKey: string;
  readonly text: string;
  replyKey: string | null;
}

let sent: SentPrompt | null = null;

export function noteGeminiSentPrompt(userKey: string, text: string): void {
  sent = { userKey, text, replyKey: null };
}

/** The reply key `turns.waitReply` handed back for the prompt sent as `userKey`. */
export function noteGeminiSentReply(userKey: string, replyKey: string): void {
  if (sent?.userKey === userKey) sent.replyKey = replyKey;
}

export function forgetGeminiSentPrompt(): void {
  sent = null;
}

/** The text sent as `userKey`, or null when this tab did not send it. */
export function readGeminiSentText(userKey: string): string | null {
  return sent?.userKey === userKey ? sent.text : null;
}

/** The text whose reply was handed back as `replyKey`, or null. */
export function readGeminiSentTextForReply(replyKey: string): string | null {
  return sent?.replyKey === replyKey ? sent.text : null;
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

/** The last user turn on the page whose authored text is `text`. */
export function findGeminiSentUser(
  messages: readonly ConversationMessage[],
  text: string,
): { readonly host: HTMLElement; readonly index: number } | null {
  const users = messages.filter((turn) => turn.role === 'user');
  for (let i = users.length - 1; i >= 0; i--) {
    if (isGeminiSentPrompt(users[i].host, text)) return { host: users[i].host, index: i };
  }
  return null;
}

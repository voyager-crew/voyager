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

/** What was sent and where: its index among the user turns when the send was confirmed. */
export interface GeminiSentPrompt {
  readonly text: string;
  readonly index: number;
}

interface SentRecord extends GeminiSentPrompt {
  readonly userKey: string;
  replyKey: string | null;
}

let sent: SentRecord | null = null;

export function noteGeminiSentPrompt(userKey: string, text: string, index: number): void {
  sent = { userKey, text, index, replyKey: null };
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
  return sent?.userKey === userKey ? { text: sent.text, index: sent.index } : null;
}

/** The prompt whose reply was handed back as `replyKey`, or null. */
export function readGeminiSentPromptForReply(replyKey: string): GeminiSentPrompt | null {
  return sent?.replyKey === replyKey ? { text: sent.text, index: sent.index } : null;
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

/**
 * The sent prompt's user turn: the latest one with its text at or after where it was sent.
 * Turns only hydrate above it, so an earlier match is an older prompt with the same text.
 */
export function findGeminiSentUser(
  messages: readonly ConversationMessage[],
  prompt: GeminiSentPrompt,
): HTMLElement | null {
  const users = messages.filter((turn) => turn.role === 'user');
  for (let i = users.length - 1; i >= prompt.index; i--) {
    if (isGeminiSentPrompt(users[i].host, prompt.text)) return users[i].host;
  }
  return null;
}

/** `user` is the sent prompt: its text, at or after where it was sent. */
export function isGeminiSentUser(
  messages: readonly ConversationMessage[],
  user: HTMLElement,
  prompt: GeminiSentPrompt,
): boolean {
  const index = messages.filter((turn) => turn.role === 'user').findIndex((t) => t.host === user);
  return index >= prompt.index && isGeminiSentPrompt(user, prompt.text);
}

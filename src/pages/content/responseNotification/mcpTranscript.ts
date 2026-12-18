import { readGeminiContentTurns } from '@/core/gemini/conversationTurns';
import {
  findGeminiMcpApprovalTurns,
  hasGeminiMcpApprovalCard,
  hasGeminiMcpApprovalEvidence,
  isAwaitingGeminiMcpApproval,
} from '@/core/gemini/mcpApproval';
import { resolveGeminiTurnOperation } from '@/core/gemini/selectors';
import { filterTopLevel } from '@/core/utils/array';

import {
  getLatestUserPrompt as getLatestPagePrompt,
  getLatestUserPromptText,
  getVisibleElementText,
  normalizePromptIdentity,
  toNotificationPrompt,
} from './pageSnapshot';

/**
 * Gemini MCP approval reads for completion notifications. They read only the
 * visible transcript: Gemini keeps earlier chats mounted in hidden mains, in
 * any order, and their cards or prompts must not affect this chat.
 */

interface VisibleTranscript {
  /** The newest user turn is an MCP approval press. */
  readonly latestIsApproval: boolean;
  readonly approvals: number;
  /** The newest real prompt, for display. */
  readonly prompt: string;
  /** The newest reply with any content. */
  readonly reply: HTMLElement | null;
}

function readTurns() {
  return resolveGeminiTurnOperation(
    (view) => readGeminiContentTurns(view, document),
    (candidate) => candidate.users.length > 0,
  ).value;
}

/**
 * Replies of the visible transcript, to tell a fresh reply from an earlier one. Empty
 * placeholders are skipped: Gemini mounts one while a request is pending and fills it later.
 */
export function getTranscriptReplies(): HTMLElement[] {
  return filterTopLevel(readTurns().assistants).filter((reply) => reply.textContent?.trim());
}

function readVisibleTranscript(): VisibleTranscript {
  const turns = readTurns();
  const users = filterTopLevel(turns.users);
  const text = new Map(
    users.map((user) => [user, normalizePromptIdentity(getVisibleElementText(user))]),
  );
  const approvals = findGeminiMcpApprovalTurns(
    users,
    (user) => turns.replies.get(user),
    (user) => text.get(user) ?? '',
    turns.root,
  );
  const prompt = users.findLast((user) => !approvals.has(user) && text.get(user));
  return {
    latestIsApproval: approvals.has(users[users.length - 1]),
    approvals: approvals.size,
    prompt: toNotificationPrompt(prompt ? (text.get(prompt) ?? '') : ''),
    reply: filterTopLevel(turns.assistants).findLast((reply) => reply.textContent?.trim()) ?? null,
  };
}

/** Null unless the page shows any MCP evidence; a page without cards keeps the plain reads. */
function readMcpTranscript(): VisibleTranscript | null {
  return hasGeminiMcpApprovalEvidence(document, getLatestUserPromptText())
    ? readVisibleTranscript()
    : null;
}

/** Display only. MCP approval presses are skipped; the prompt that led to them is shown. */
export function getLatestUserPrompt(): string {
  const transcript = readMcpTranscript();
  return transcript?.approvals ? transcript.prompt : getLatestPagePrompt();
}

/** The visible transcript's newest real prompt, also before an approval bubble mounts. */
export function getLatestTranscriptPrompt(): string {
  return readVisibleTranscript().prompt;
}

/** The newest visible user turn answers an MCP approval card. */
export function isLatestUserTurnMcpApproval(): boolean {
  return readMcpTranscript()?.latestIsApproval ?? false;
}

export type McpBackgroundVerdict = 'notify' | 'hold' | 'wait';

/** Completion gating for turns where Gemini stops for an MCP approval. */
export function createMcpCompletionGate() {
  // Turns that stopped for an approval are never announced, not even once answered.
  let held = new WeakSet<HTMLElement>();
  const holds = (reply: HTMLElement | null): boolean => {
    if (!reply) return false;
    if (held.has(reply)) return true;
    if (!isAwaitingGeminiMcpApproval(reply)) return false;
    held.add(reply);
    return true;
  };
  return {
    reset(): void {
      held = new WeakSet();
    },
    /** The visible transcript's newest reply waits for an approval. */
    holdsLatest(): boolean {
      return holds(readMcpTranscript()?.reply ?? null);
    },
    /** Judge a finished background request by the reply it produced in this chat. */
    background(request: {
      readonly previousResponses: readonly HTMLElement[];
      readonly approval: boolean;
    }): McpBackgroundVerdict {
      const transcript = request.approval ? readVisibleTranscript() : readMcpTranscript();
      if (!transcript) return 'notify';
      const { reply } = transcript;
      const fresh = !!reply && !request.previousResponses.includes(reply);
      if (fresh) return holds(reply) ? 'hold' : 'notify';
      // In a tool-call chain the stream can end before its turn paints; a mutation flushes again.
      return request.approval || hasGeminiMcpApprovalCard(reply) ? 'wait' : 'notify';
    },
  };
}

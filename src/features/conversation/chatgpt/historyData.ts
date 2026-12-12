import { isRecord } from '@/core/utils/record';

import { plainReplyMarkdown } from './replyMarkup';

/**
 * The turns before the first one ChatGPT's page will render, read from its
 * own conversation endpoint.
 *
 * Measured live (November 2026, #1071): the thread loads older history only on
 * a trusted wheel or touch. Setting `scrollTop`, stepping it up, and dispatched
 * wheel or key events all leave "Loading older messages" spinning, so a long
 * conversation cannot be crawled from its start. The endpoint
 * `GET /backend-api/conversation/<id>` answers the whole message tree:
 * - `mapping` holds nodes `{ id, parent, message }`; a node's ancestors are the
 *   branch it sits on, whichever branch `current_node` names;
 * - a turn's `data-turn-key` on the page is its prompt's message id;
 * - the page shows a reply as the turn's assistant `text` messages addressed to
 *   `all` outside the `commentary` channel; thoughts, tool calls and tool
 *   output are not shown, and `data-chatgpt-search-message-ids` lists exactly
 *   the prompt's id and those replies' ids.
 */

export interface ChatGptHistoryAttachment {
  readonly name: string;
  readonly type: string;
}

/** One turn read from the endpoint, in the shape the page renders it. */
export interface ChatGptApiTurn {
  readonly key: string;
  readonly user: string;
  readonly attachments: readonly ChatGptHistoryAttachment[];
  readonly assistant: string;
  /** The prompt's id and the shown replies' ids, as the page lists them. */
  readonly ids: readonly string[];
}

type Json = Record<string, unknown>;

function record(value: unknown): Json | null {
  return isRecord(value) ? value : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Citation spans ChatGPT writes between private-use markers, e.g. `citeturn0search1`. */
const CITATION_SPAN = new RegExp('\ue200[^\ue201]*\ue201', 'g');

function stripCitations(body: string, message: Json): string {
  let result = body;
  const references = record(message.metadata)?.content_references;
  if (Array.isArray(references)) {
    for (const reference of references) {
      const matched = text(record(reference)?.matched_text);
      if (matched) result = result.split(matched).join(text(record(reference)?.alt));
    }
  }
  return result.replace(CITATION_SPAN, '');
}

function stringParts(message: Json): string[] {
  const parts = record(message.content)?.parts;
  return Array.isArray(parts)
    ? parts.filter((part): part is string => typeof part === 'string')
    : [];
}

function attachmentsOf(message: Json): ChatGptHistoryAttachment[] {
  const list = record(message.metadata)?.attachments;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    const name = text(record(entry)?.name).trim();
    if (!name) return [];
    return [{ name, type: name.match(/\.([a-z0-9]{1,12})$/i)?.[1].toLowerCase() ?? 'file' }];
  });
}

function isShown(message: Json): boolean {
  return record(message.metadata)?.is_visually_hidden_from_conversation !== true;
}

function role(message: Json): string {
  return text(record(message.author)?.role);
}

function isPrompt(message: Json): boolean {
  const type = text(record(message.content)?.content_type);
  return (
    role(message) === 'user' &&
    text(message.recipient) === 'all' &&
    isShown(message) &&
    (type === 'text' || type === 'multimodal_text')
  );
}

function isShownReply(message: Json): boolean {
  return (
    role(message) === 'assistant' &&
    text(message.recipient) === 'all' &&
    text(record(message.content)?.content_type) === 'text' &&
    text(message.channel) !== 'commentary' &&
    isShown(message)
  );
}

/** The messages from the root down to `lastId` inclusive, oldest first. */
function branchMessages(mapping: Json, lastId: string): Json[] {
  const branch: Json[] = [];
  const seen = new Set<string>();
  for (let id = lastId; id && !seen.has(id); id = text(record(mapping[id])?.parent)) {
    seen.add(id);
    const message = record(record(mapping[id])?.message);
    if (message) branch.push(message);
  }
  return branch.reverse();
}

/**
 * The turns strictly before the node `beforeId`, oldest first, on that node's
 * own branch. Throws when the tree does not hold the node.
 */
export function parseTurnsBefore(data: unknown, beforeId: string): ChatGptApiTurn[] {
  const mapping = record(record(data)?.mapping);
  if (!mapping || !record(mapping[beforeId])) throw new Error('chatgpt_export_history_mismatch');
  return branchTurns(branchMessages(mapping, text(record(mapping[beforeId])?.parent)));
}

/**
 * Every turn on the branch the server last saved (`current_node`), oldest
 * first. Throws when the tree does not hold that node.
 */
export function parseCurrentBranch(data: unknown): ChatGptApiTurn[] {
  const mapping = record(record(data)?.mapping);
  const leaf = text(record(data)?.current_node);
  if (!mapping || !leaf || !record(mapping[leaf])) {
    throw new Error('chatgpt_export_history_mismatch');
  }
  return branchTurns(branchMessages(mapping, leaf));
}

function branchTurns(branch: readonly Json[]): ChatGptApiTurn[] {
  interface Draft {
    key: string;
    user: string;
    attachments: ChatGptHistoryAttachment[];
    replies: string[];
    ids: string[];
  }
  const turns: Draft[] = [];
  let current: Draft | null = null;
  for (const message of branch) {
    const id = text(message.id);
    if (!id) continue;
    if (isPrompt(message)) {
      current = {
        key: id,
        user: stringParts(message).join('\n\n').trim(),
        attachments: attachmentsOf(message),
        replies: [],
        ids: [id],
      };
      turns.push(current);
    } else if (isShownReply(message)) {
      const body = plainReplyMarkdown(stripCitations(stringParts(message).join(''), message));
      if (!current) {
        // A reply before any prompt, such as a GPT's greeting, is its own item.
        current = { key: id, user: '', attachments: [], replies: [], ids: [] };
        turns.push(current);
      }
      current.ids.push(id);
      if (body) current.replies.push(body);
    }
  }
  return turns.map((turn) => ({
    key: turn.key,
    user: turn.user,
    attachments: turn.attachments,
    assistant: turn.replies.join('\n\n'),
    ids: turn.ids,
  }));
}

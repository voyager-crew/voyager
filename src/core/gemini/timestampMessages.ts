import { type TimestampEdit, isTimestampTurnId } from './timestampStore';

export const TIMESTAMP_WRITE_MESSAGE = 'gv.gemini.timestamps.write';

function isConversationId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^gemini:(?:conv:[^:/?#\s]+|[\w-]+:tab:[\w-]+)(?::acct:[\w-]+)?$/.test(value)
  );
}

function parseEdit(value: unknown): TimestampEdit | null {
  if (!value || typeof value !== 'object' || !('kind' in value)) return null;
  switch (value.kind) {
    case 'retire-legacy':
      return { kind: 'retire-legacy' };
    case 'clear':
      if (!('conversationId' in value) || !isConversationId(value.conversationId)) return null;
      return { kind: 'clear', conversationId: value.conversationId };
    case 'adopt': {
      if (
        !('source' in value) ||
        !isConversationId(value.source) ||
        !value.source.includes(':tab:') ||
        !('target' in value) ||
        !isConversationId(value.target) ||
        !value.target.startsWith('gemini:conv:') ||
        value.source.split(':acct:')[1] !== value.target.split(':acct:')[1] ||
        !('turnIds' in value) ||
        !Array.isArray(value.turnIds) ||
        !value.turnIds.every(isTimestampTurnId)
      )
        return null;
      return { kind: 'adopt', source: value.source, target: value.target, turnIds: value.turnIds };
    }
    case 'record': {
      if (
        !('conversationId' in value) ||
        !isConversationId(value.conversationId) ||
        !('turnId' in value) ||
        !isTimestampTurnId(value.turnId) ||
        !('timestamp' in value) ||
        typeof value.timestamp !== 'number' ||
        !Number.isFinite(value.timestamp) ||
        !('source' in value) ||
        (value.source !== 'history' && value.source !== 'first-seen')
      )
        return null;
      return {
        kind: 'record',
        conversationId: value.conversationId,
        turnId: value.turnId,
        timestamp: value.timestamp,
        source: value.source,
      };
    }
    default:
      return null;
  }
}

export function parseTimestampEdits(payload: unknown): TimestampEdit[] | null {
  if (!Array.isArray(payload) || payload.length === 0) return null;
  const edits: TimestampEdit[] = [];
  for (const value of payload) {
    const edit = parseEdit(value);
    if (!edit) return null;
    edits.push(edit);
  }
  return edits;
}

export async function sendTimestampEdits(edits: readonly TimestampEdit[]): Promise<void> {
  const reply: unknown = await chrome.runtime.sendMessage({
    type: TIMESTAMP_WRITE_MESSAGE,
    payload: edits,
  });
  if (!reply || typeof reply !== 'object' || !('ok' in reply) || reply.ok !== true) {
    throw new Error('Message timestamps could not be saved');
  }
}

import { isTimestampTurnId } from '@/core/gemini/timestampStore';
import { hashString } from '@/core/utils/hash';

import { getLegacyTurnIndex, isServerTurnId } from '../fork/turnId';
import type { TimestampService } from './TimestampService';

/** Positional aliases come from complete history, never the mounted DOM window. */
export function getLocalMessageTimestamp(
  service: TimestampService,
  cid: string,
  aliases: readonly string[],
  text: string,
): number | null {
  for (const alias of aliases) {
    if (!isTimestampTurnId(alias)) continue;
    const timestamp = service.getTimestamp(cid, alias);
    if (timestamp !== null) return timestamp;
  }
  // The v2 records that predate account scopes have no account owner. Only
  // read a time proved by both the current conversation and a server reply id.
  // A positional or synthetic key can refer to a different user's message.
  const base = cid.split(':acct:')[0];
  if (base !== cid && base.startsWith('gemini:conv:')) {
    for (const alias of aliases) {
      if (!isServerTurnId(alias) || !isTimestampTurnId(alias)) continue;
      const time = service.getTimestamp(base, alias);
      if (time !== null) return time;
    }
  }
  const fullIndex = aliases.map(getLegacyTurnIndex).find((value) => value !== null);
  if (fullIndex === undefined) return null;
  const legacyId = `u-${hashString((text || `user-${fullIndex}`) + '|' + fullIndex)}`;
  return isTimestampTurnId(legacyId) ? service.getTimestamp(cid, legacyId) : null;
}

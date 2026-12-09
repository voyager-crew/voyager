/**
 * `turns.read` (passive) for AI Studio: the reply's text as Markdown, its
 * thought summaries, and its media as `kind: "media"` candidates (images and
 * videos as page blob: URLs, a song as the player's data: URL). The bytes
 * are only read by `files.download`.
 */
import type { TurnsReadParams, TurnsReadResult } from '@/features/bridge/protocol';

import { sha256Hex } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { aiStudioRouteMatches, isAiStudioRunning } from '../pageReaders';
import {
  type AiStudioTurn,
  mediaCandidates,
  readAiStudioSong,
  readLatestReply,
  readReplyEndingAt,
  readReplyMedia,
  replyMarkdown,
  replyThoughts,
} from '../turnReaders';

function songFileName(title: string): string {
  const base = title
    .replace(/[/\\\0:*?"<>|]+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${base || 'song'}.mp3`;
}

async function readSong(
  ctx: SiteOpContext['ctx'],
  turnKey: string | null,
): Promise<TurnsReadResult> {
  const song = readAiStudioSong();
  if (!song || (turnKey !== null && song.key !== turnKey)) {
    return ctx.fail('not-found', 'The AI Studio song is no longer in the player.', { turnKey });
  }
  const markdown = song.title ? `# ${song.title}` : '';
  return {
    markdown,
    turnKey: song.key,
    textSha256: await sha256Hex(markdown),
    files: [{ kind: 'media', label: songFileName(song.title), controlRef: `aistudio:${song.key}` }],
  };
}

export async function runAiStudioTurnsRead(
  { ctx }: SiteOpContext,
  params: TurnsReadParams,
): Promise<TurnsReadResult> {
  if (!aiStudioRouteMatches(params.conversationId)) {
    ctx.fail('unverified', 'The AI Studio tab shows another prompt.', {
      expected: params.conversationId,
    });
  }
  const key = 'latest' in params ? null : params.assistantTurnKey;
  if (key?.startsWith('music-') || (key === null && readAiStudioSong() !== null)) {
    if (key === null && isAiStudioRunning()) {
      ctx.fail('unverified', 'AI Studio is still composing the song.');
    }
    return readSong(ctx, key);
  }
  if (key === null && isAiStudioRunning()) {
    ctx.fail('unverified', 'AI Studio is still writing the latest reply.');
  }
  const reply: AiStudioTurn[] | null = key === null ? readLatestReply() : readReplyEndingAt(key);
  if (!reply || reply.length === 0) {
    return ctx.fail('not-found', 'The AI Studio reply was not found on the page.', { key });
  }
  const markdown = replyMarkdown(reply);
  const thoughts = replyThoughts(reply);
  const last = reply[reply.length - 1];
  return {
    markdown,
    ...(thoughts ? { thoughts } : {}),
    turnKey: last.key,
    textSha256: await sha256Hex(markdown),
    files: mediaCandidates(readReplyMedia(reply)),
  };
}

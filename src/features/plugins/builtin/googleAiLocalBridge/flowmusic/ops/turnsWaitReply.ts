/**
 * `turns.waitReply` (passive) for Flow Music (`www.flowmusic.app`):
 * waits for Lyria track generation / assistant reply + `<audio>` elements or
 * stem download controls to finish and stabilize.
 */
import {
  type TurnsWaitReplyParams,
  type TurnsWaitReplyResult,
  WAIT_REPLY_DEFAULT_STABLE_MS,
  WAIT_REPLY_DEFAULT_STALL_MS,
  WAIT_REPLY_DEFAULT_TIMEOUT_MS,
  type WaitReplyProgress,
} from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import type { SiteOpContext } from '../../shared/runtime';
import { PROGRESS_EVERY_MS } from '../../shared/siteHelpers';
import {
  DEFAULT_FLOWMUSIC_CONVERSATION_ID,
  findFlowMusicUserPart,
  flowMusicRouteMatches,
  hasFlowMusicBusy,
  hasFlowMusicPartBusy,
  readAudioElements,
  readAudioSrc,
  readFlowMusicAssistantTurns,
  readFlowMusicConversationId,
  readFlowMusicReplyParts,
  readFlowMusicSongLinks,
  readFlowMusicTrackCards,
  readFlowMusicUserTurns,
  readTurnKey,
} from '../pageReaders';

const CYCLE_MS = 500;
/** A reply with a track is done once nothing in it moved for this long. */
const TRACK_SETTLE_MS = 5_000;
/**
 * A reply with no track yet (an acknowledgement, a question back) is done only
 * after this long without a change: Producer often writes before it composes.
 */
const TEXT_ONLY_QUIET_MS = 120_000;
/** A song card counting up ("Generating song 23%", live 2026-12-15). */
const GENERATING_RE = /generating song\s*\d+\s*%/i;
/** A song card that gave up; Producer retried one on its own 4 s later (live 2026-12-15). */
const SONG_FAILED_RE =
  /didn['’]t finish|something went wrong|couldn['’]t (?:make|generate|finish)/i;
const RETRY_GRACE_MS = 30_000;
const ERROR_RE = /something went wrong|unable to generate|generation failed|出错|无法生成/i;

function findTurnAfter(afterUserTurnKey: string): {
  turn: HTMLElement | null;
  turnIndex: number;
  audioBaseline: number;
  trackBaseline: number;
} {
  const batchMatch = /^fm-batch-(\d+)-(\d+)(?:-(\d+))?$/.exec(afterUserTurnKey);
  if (batchMatch) {
    const assistants = readFlowMusicAssistantTurns();
    const idx = assistants.length > Number(batchMatch[1]) ? assistants.length - 1 : -1;
    return {
      turn: idx >= 0 ? assistants[idx] : null,
      turnIndex: idx,
      audioBaseline: Number(batchMatch[2]),
      trackBaseline: batchMatch[3] ? Number(batchMatch[3]) : 0,
    };
  }
  const users = readFlowMusicUserTurns();
  const userIdx = users.findIndex((u, i) => readTurnKey(u, 'fm-user', i) === afterUserTurnKey);
  const assistants = readFlowMusicAssistantTurns();
  if (userIdx >= 0) {
    const userEl = users[userIdx];
    const nextUser = users[userIdx + 1] ?? null;
    const idx = assistants.findIndex(
      (a) =>
        Boolean(userEl.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (!nextUser ||
          Boolean(a.compareDocumentPosition(nextUser) & Node.DOCUMENT_POSITION_FOLLOWING)),
    );
    return {
      turn: idx >= 0 ? assistants[idx] : null,
      turnIndex: idx,
      audioBaseline: 0,
      trackBaseline: 0,
    };
  }
  const lastIdx = assistants.length - 1;
  return {
    turn: lastIdx >= 0 ? assistants[lastIdx] : null,
    turnIndex: lastIdx,
    audioBaseline: 0,
    trackBaseline: 0,
  };
}

function findFlowMusicError(): string | null {
  for (const el of queryAll<HTMLElement>(document, '[role="alert"], .error-message')) {
    if (!isRendered(el)) continue;
    const text = normalizeForCompare(el.textContent ?? '');
    if (text && ERROR_RE.test(text)) return text;
  }
  return null;
}

export async function runFlowMusicTurnsWaitReply(
  { ctx }: SiteOpContext,
  params: TurnsWaitReplyParams,
): Promise<TurnsWaitReplyResult> {
  const startedAt = ctx.now();
  const timeoutMs = params.timeoutMs ?? WAIT_REPLY_DEFAULT_TIMEOUT_MS;
  const stableMs = params.stableMs ?? WAIT_REPLY_DEFAULT_STABLE_MS;
  const stallMs = params.stallMs ?? WAIT_REPLY_DEFAULT_STALL_MS;

  if (!flowMusicRouteMatches(params.conversationId)) {
    ctx.fail('unverified', 'The Flow Music tab shows another session.', {
      expected: params.conversationId,
    });
  }

  let signature = '';
  let changedAt = startedAt;
  let lastProgressAt = startedAt;
  let activeAt = startedAt;
  let sawBusy = false;

  const look = (): { readonly result: TurnsWaitReplyResult } | null => {
    const now = ctx.now();
    if (!flowMusicRouteMatches(params.conversationId)) {
      ctx.fail('cancelled', 'The tab left the Flow Music session.', {
        reason: 'route-changed',
      });
    }
    const err = findFlowMusicError();
    if (err) {
      ctx.fail('reply-failed', 'Flow Music could not finish the track.', {
        errorText: err,
      });
    }

    const userPart = findFlowMusicUserPart(params.afterUserTurnKey);
    if (userPart) return lookChatReply(userPart, now);

    const busy = hasFlowMusicBusy();
    sawBusy ||= busy;

    const { turn, turnIndex, audioBaseline, trackBaseline } = findTurnAfter(
      params.afterUserTurnKey,
    );
    const audios = turn ? readAudioElements(turn) : readAudioElements().slice(audioBaseline);
    const tracks = readFlowMusicTrackCards(turn ?? document);
    const relevantTracks = turn ? tracks : tracks.slice(trackBaseline);
    const sigTracks = relevantTracks.length > 0 ? relevantTracks : tracks;
    const bodyText = turn ? normalizeForCompare(turn.textContent ?? '') : '';
    const audioUrls = audios.map(readAudioSrc).filter(Boolean);
    const trackSig = sigTracks.map((t) => `${t.title}:${t.description}`).join('|');
    const hasContent =
      bodyText.length > 0 ||
      audioUrls.length > 0 ||
      tracks.length > trackBaseline ||
      (tracks.length > 0 && sawBusy && !busy);
    const nextSig = `${bodyText.length}:${bodyText.slice(-80)}:${audioUrls.join('|')}:${trackSig}`;

    if (nextSig !== signature) {
      signature = nextSig;
      changedAt = now;
      activeAt = now;
    }
    if (busy) activeAt = now;

    if (hasContent && !busy && now - changedAt >= stableMs) {
      const assistantTurnKey = turn
        ? readTurnKey(turn, 'fm-assistant', turnIndex)
        : audioUrls.length === 0 && tracks.length > 0
          ? `fm-tracks-${trackBaseline}-${tracks.length}`
          : `fm-audio-${audioBaseline}-${readAudioElements().length}`;
      const savedId =
        params.conversationId === DEFAULT_FLOWMUSIC_CONVERSATION_ID
          ? readFlowMusicConversationId()
          : null;
      return {
        result: {
          assistantTurnKey,
          status: 'complete',
          elapsedMs: now - startedAt,
          ...(savedId ? { conversation: { conversationId: savedId, url: location.href } } : {}),
          evidence: {
            sawBusy,
            audioCount: audioUrls.length,
            trackCount: tracks.length,
            stableForMs: now - changedAt,
          },
        },
      };
    }

    const phase: WaitReplyProgress['phase'] = !hasContent
      ? 'thinking'
      : busy
        ? 'streaming'
        : 'finalizing';
    if (now - lastProgressAt >= PROGRESS_EVERY_MS) {
      lastProgressAt = now;
      ctx.progress({
        phase,
        textLength: Math.max(bodyText.length, trackSig.length),
        elapsedMs: now - startedAt,
      });
    }
    if (now - activeAt >= stallMs) {
      ctx.fail('reply-stalled', 'Flow Music showed no activity for too long.', {
        phase,
      });
    }
    if (now - startedAt >= timeoutMs) {
      ctx.fail('timeout', 'Flow Music did not finish in time.', { phase });
    }
    return null;
  };

  /** The redesigned single chat: the producer parts after the sent message. */
  function lookChatReply(
    userPart: HTMLElement,
    now: number,
  ): { readonly result: TurnsWaitReplyResult } | null {
    const parts = readFlowMusicReplyParts(userPart);
    const text = parts.map((p) => normalizeForCompare(p.textContent ?? '')).join('\n');
    const busy = hasFlowMusicBusy() || parts.some(hasFlowMusicPartBusy) || GENERATING_RE.test(text);
    sawBusy ||= busy;
    const songs = parts.flatMap((p) => readFlowMusicSongLinks(p).map((song) => song.songId));
    const tracks = parts.flatMap((p) => readFlowMusicTrackCards(p).map((t) => t.title));
    const nextSig = `${parts.length}:${text.length}:${text.slice(-80)}:${songs.join('|')}:${tracks.join('|')}:${busy}`;
    if (nextSig !== signature) {
      signature = nextSig;
      changedAt = now;
      activeAt = now;
    }
    if (busy) activeAt = now;

    const hasTrack = songs.length > 0 || tracks.length > 0;
    const quietFor = now - changedAt;
    if (!hasTrack && !busy && quietFor >= RETRY_GRACE_MS && SONG_FAILED_RE.test(text)) {
      ctx.fail('reply-failed', 'Flow Music could not finish the track.', {
        errorText: text.slice(-200),
      });
    }
    const done =
      parts.length > 0 &&
      !busy &&
      quietFor >= (hasTrack ? Math.max(stableMs, TRACK_SETTLE_MS) : TEXT_ONLY_QUIET_MS);
    if (done) {
      const withTrack = [...parts]
        .reverse()
        .find((p) => readFlowMusicSongLinks(p).length > 0 || readFlowMusicTrackCards(p).length > 0);
      const last = withTrack ?? parts[parts.length - 1];
      const assistants = readFlowMusicAssistantTurns();
      return {
        result: {
          assistantTurnKey: readTurnKey(last, 'fm-assistant', assistants.indexOf(last)),
          status: 'complete',
          elapsedMs: now - startedAt,
          evidence: {
            sawBusy,
            replyParts: parts.length,
            songCount: songs.length,
            trackCount: tracks.length,
            stableForMs: quietFor,
          },
        },
      };
    }

    const phase: WaitReplyProgress['phase'] =
      parts.length === 0 ? 'thinking' : busy || !hasTrack ? 'streaming' : 'finalizing';
    if (now - lastProgressAt >= PROGRESS_EVERY_MS) {
      lastProgressAt = now;
      ctx.progress({
        phase,
        textLength: text.length,
        elapsedMs: now - startedAt,
      });
    }
    if (now - activeAt >= stallMs) {
      ctx.fail('reply-stalled', 'Flow Music showed no activity for too long.', {
        phase,
      });
    }
    if (now - startedAt >= timeoutMs) {
      ctx.fail('timeout', 'Flow Music did not finish in time.', { phase });
    }
    return null;
  }

  for (;;) {
    const now = ctx.now();
    const stableAt = changedAt + stableMs;
    const dueAt = Math.min(
      lastProgressAt + PROGRESS_EVERY_MS,
      activeAt + stallMs,
      startedAt + timeoutMs,
      stableAt > now ? stableAt : Number.POSITIVE_INFINITY,
    );
    const found = await ctx.waitFor(look, {
      timeoutMs: Math.max(0, dueAt - now),
      minGapMs: CYCLE_MS,
      recheckMs: CYCLE_MS,
    });
    if (found) return found.result;
  }
}

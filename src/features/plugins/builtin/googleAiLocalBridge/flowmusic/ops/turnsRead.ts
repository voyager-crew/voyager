/**
 * `turns.read` (passive) for Flow Music (`www.flowmusic.app`):
 * returns Markdown summary (lyrics/description/track titles) and `<audio>` /
 * stem download links as `FileCandidate[]`.
 */
import {
  type FileCandidate,
  MAX_FILE_CANDIDATES,
  type TurnsReadParams,
  type TurnsReadResult,
} from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, queryAll, sha256Hex } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { buttonLabelText, elementToMarkdown } from '../../shared/siteHelpers';
import {
  type FlowMusicTrackCard,
  flowMusicRouteMatches,
  hasFlowMusicBusy,
  readAudioElements,
  readAudioSrc,
  readFlowMusicAssistantTurns,
  readFlowMusicReplyGroup,
  readFlowMusicSongLinks,
  readFlowMusicTrackCards,
  readTurnKey,
} from '../pageReaders';

const STEM_LINK_SELECTOR = [
  'a[download]',
  'button[aria-label*="Download" i]',
  'button[aria-label*="下载"]',
  'a[href*=".mp3"]',
  'a[href*=".wav"]',
  'a[href*=".ogg"]',
].join(', ');

function findTargetTurn(params: TurnsReadParams): {
  turn: HTMLElement | null;
  turnKey: string;
  audios: HTMLAudioElement[];
  tracks: FlowMusicTrackCard[];
} {
  const assistants = readFlowMusicAssistantTurns();
  if ('latest' in params) {
    const last = assistants.at(-1) ?? null;
    if (last) {
      return {
        turn: last,
        turnKey: readTurnKey(last, 'fm-assistant', assistants.length - 1),
        audios: readAudioElements(last),
        tracks: readFlowMusicTrackCards(last),
      };
    }
    const allAudio = readAudioElements();
    const allTracks = readFlowMusicTrackCards();
    return {
      turn: null,
      turnKey:
        allAudio.length > 0 ? `fm-audio-0-${allAudio.length}` : `fm-tracks-0-${allTracks.length}`,
      audios: allAudio,
      tracks: allTracks,
    };
  }

  const trackMatch = /^fm-tracks-(\d+)-(\d+)$/.exec(params.assistantTurnKey);
  if (trackMatch) {
    const start = Number(trackMatch[1]);
    const end = Number(trackMatch[2]);
    const allTracks = readFlowMusicTrackCards();
    const sliced = allTracks.slice(start, end > start ? end : undefined);
    return {
      turn: null,
      turnKey: params.assistantTurnKey,
      audios: readAudioElements(),
      tracks: sliced.length > 0 ? sliced : allTracks,
    };
  }

  const audioMatch = /^fm-audio-(\d+)-(\d+)$/.exec(params.assistantTurnKey);
  if (audioMatch) {
    const start = Number(audioMatch[1]);
    const end = Number(audioMatch[2]);
    return {
      turn: null,
      turnKey: params.assistantTurnKey,
      audios: readAudioElements().slice(start, end > start ? end : undefined),
      tracks: readFlowMusicTrackCards(),
    };
  }

  for (let i = 0; i < assistants.length; i += 1) {
    const key = readTurnKey(assistants[i], 'fm-assistant', i);
    if (key === params.assistantTurnKey) {
      return {
        turn: assistants[i],
        turnKey: key,
        audios: readAudioElements(assistants[i]),
        tracks: readFlowMusicTrackCards(assistants[i]),
      };
    }
  }
  return {
    turn: null,
    turnKey: params.assistantTurnKey,
    audios: [],
    tracks: [],
  };
}

function discoverAudioCandidates(
  scope: ParentNode,
  audios: readonly HTMLAudioElement[],
): FileCandidate[] {
  const seenHrefs = new Set<string>();
  const candidates: FileCandidate[] = [];
  let mediaIdx = 0;
  let btnIdx = 0;

  for (const audio of audios) {
    const src = readAudioSrc(audio);
    if (!src || seenHrefs.has(src)) continue;
    seenHrefs.add(src);
    const titleEl = audio
      .closest('.track-card, [data-testid*="track"], article, div')
      ?.querySelector('.track-title, h3, h4');
    const label =
      normalizeForCompare(audio.getAttribute('aria-label') || titleEl?.textContent || '') ||
      `Track ${mediaIdx + 1}`;
    candidates.push({
      kind: 'media',
      label,
      href: src,
      controlRef: `fm:audio:${mediaIdx++}`,
    });
  }

  for (const el of queryAll<HTMLElement>(scope, STEM_LINK_SELECTOR)) {
    if (!isRendered(el)) continue;
    const href = el instanceof HTMLAnchorElement ? el.getAttribute('href')?.trim() : undefined;
    if (href && seenHrefs.has(href)) continue;
    if (href) seenHrefs.add(href);
    candidates.push({
      kind: href ? 'media' : 'button',
      label: buttonLabelText(el) || `Stem ${btnIdx + 1}`,
      ...(href ? { href } : {}),
      controlRef: `fm:btn:${btnIdx++}`,
    });
  }

  // A song is listed only once the page has loaded its audio; its id is the
  // handle, so two turns' songs never share one.
  for (const song of readFlowMusicSongLinks(scope)) {
    if (!song.audioUrl || seenHrefs.has(song.audioUrl)) continue;
    seenHrefs.add(song.audioUrl);
    candidates.push({
      kind: 'media',
      label: song.title.slice(0, 200),
      href: song.audioUrl,
      controlRef: `fm:song:${song.songId.toLowerCase()}`,
    });
  }

  return candidates.slice(0, MAX_FILE_CANDIDATES);
}

export async function runFlowMusicTurnsRead(
  { ctx }: SiteOpContext,
  params: TurnsReadParams,
): Promise<TurnsReadResult> {
  if (!flowMusicRouteMatches(params.conversationId)) {
    ctx.fail('unverified', 'The Flow Music tab shows another session.', {
      expected: params.conversationId,
    });
  }
  const hasContent = ({ turn, audios, tracks }: ReturnType<typeof findTargetTurn>): boolean =>
    Boolean(turn?.textContent?.trim() || audios.length || tracks.length);
  let target = findTargetTurn(params);
  if (hasFlowMusicBusy() || !hasContent(target)) {
    // Session navigation can mount the composer before its track list hydrates.
    let signature = '';
    let changedAt = ctx.now();
    const hydrated = await ctx.waitFor(
      () => {
        ctx.guard();
        if (hasFlowMusicBusy()) {
          signature = '';
          return null;
        }
        const current = findTargetTurn(params);
        if (!hasContent(current)) {
          signature = '';
          return null;
        }
        const nextSignature = JSON.stringify([
          current.turnKey,
          current.turn?.textContent,
          current.audios.map(readAudioSrc),
          current.tracks.map(({ title, description }) => [title, description]),
        ]);
        if (nextSignature !== signature) {
          signature = nextSignature;
          changedAt = ctx.now();
        }
        return ctx.now() - changedAt >= 500 ? current : null;
      },
      { timeoutMs: budgetRemaining(ctx, 6_000), recheckMs: 250 },
    );
    target = hydrated ?? findTargetTurn(params);
  }
  if (hasFlowMusicBusy()) {
    ctx.fail('unverified', 'Flow Music is still generating audio.', {
      reason: 'still-generating',
    });
  }

  const { turn, turnKey, audios, tracks } = target;
  // The redesigned chat splits one reply over several producer parts (words, then the track).
  const group = turn?.matches('.chat-history-part') === true ? readFlowMusicReplyGroup(turn) : null;
  if (group && group.length > 1) {
    return readReplyGroup(group, turnKey);
  }
  // Never the bottom player outside <main>: it shows the last track played anywhere.
  const scope = turn ?? document.querySelector<HTMLElement>('main') ?? document.body;
  const trackCards = tracks.length > 0 ? tracks : readFlowMusicTrackCards(scope);
  if (!turn && audios.length === 0 && trackCards.length === 0) {
    return ctx.fail('selector-missing', 'No Flow Music reply or audio track was found.');
  }

  const fallbackAudios = audios.length > 0 ? audios : readAudioElements(scope);
  const files = discoverAudioCandidates(scope, fallbackAudios);

  let markdown = turn ? elementToMarkdown(turn) : '';
  if (trackCards.length > 0) {
    const missing = trackCards.filter((t) => !markdown.includes(t.title));
    const cardsToRender = markdown ? missing : trackCards;
    if (cardsToRender.length > 0) {
      const trackMd = cardsToRender
        .map((t) => {
          const lines = [`## ${t.title}`];
          if (t.description) lines.push(t.description);
          lines.push(`Session: ${location.href}`);
          return lines.join('\n');
        })
        .join('\n\n');
      markdown = markdown ? `${markdown}\n\n${trackMd}` : trackMd;
    }
  }
  if (!markdown && files.length > 0) {
    markdown = [
      `## Flow Music Generation (${files.length} audio file${files.length === 1 ? '' : 's'})`,
      '',
      ...files.map((f, idx) => `${idx + 1}. **${f.label}**`),
    ].join('\n');
  }

  if (!markdown && files.length === 0) {
    ctx.fail('unverified', 'Flow Music rendered an empty reply.', { turnKey });
  }

  return {
    markdown,
    turnKey,
    textSha256: await sha256Hex(markdown),
    files,
  };
}

async function readReplyGroup(
  group: readonly HTMLElement[],
  turnKey: string,
): Promise<TurnsReadResult> {
  const sections: string[] = [];
  const files: FileCandidate[] = [];
  const seen = new Set<string>();
  for (const part of group) {
    let md = elementToMarkdown(part);
    const missing = readFlowMusicTrackCards(part).filter((t) => !md.includes(t.title));
    if (missing.length > 0) {
      const cards = missing.map((t) => [`## ${t.title}`, t.description].filter(Boolean).join('\n'));
      md = [md, ...cards].filter(Boolean).join('\n\n');
    }
    if (md) sections.push(md);
    for (const file of discoverAudioCandidates(part, readAudioElements(part))) {
      const id = file.href ?? file.controlRef;
      if (seen.has(id)) continue;
      seen.add(id);
      files.push(file);
    }
  }
  const markdown = [...sections, `Session: ${location.href}`].join('\n\n');
  return {
    markdown,
    turnKey,
    textSha256: await sha256Hex(markdown),
    files: files.slice(0, MAX_FILE_CANDIDATES),
  };
}

/**
 * Chat turns, media and the music player on AI Studio. One reply spans
 * several `ms-chat-turn`s (a thought turn, then answer or media turns), so a
 * reply is every model turn between its user turn and the next one.
 */
import type { FileCandidate } from '@/features/bridge/protocol';

import { hashText, isVoyagerUiElement, normalizeForCompare, queryAll } from '../shared/domUtils';
import { elementToMarkdown } from '../shared/siteHelpers';

export type AiStudioTurnRole = 'user' | 'model';

export interface AiStudioTurn {
  readonly element: HTMLElement;
  readonly key: string;
  readonly role: AiStudioTurnRole;
}

function roleOf(turn: HTMLElement): AiStudioTurnRole | null {
  const role = turn.querySelector('[data-turn-role]')?.getAttribute('data-turn-role') ?? '';
  if (/^user$/i.test(role)) return 'user';
  if (/^model$/i.test(role)) return 'model';
  return null;
}

export function readAiStudioTurns(): AiStudioTurn[] {
  const turns: AiStudioTurn[] = [];
  for (const element of queryAll<HTMLElement>(document, 'ms-chat-turn')) {
    if (isVoyagerUiElement(element)) continue;
    const role = roleOf(element);
    if (!role) continue;
    turns.push({ element, role, key: element.id || `ms-turn-${turns.length}` });
  }
  return turns;
}

/** The model turns that answer the user turn `userKey`, in page order. */
export function readReplyAfter(userKey: string): AiStudioTurn[] | null {
  const turns = readAiStudioTurns();
  const index = turns.findIndex((turn) => turn.key === userKey && turn.role === 'user');
  if (index < 0) return null;
  const reply: AiStudioTurn[] = [];
  for (const turn of turns.slice(index + 1)) {
    if (turn.role === 'user') break;
    reply.push(turn);
  }
  return reply;
}

/** The reply that ends with the model turn `lastKey`: back to the previous user turn. */
export function readReplyEndingAt(lastKey: string): AiStudioTurn[] | null {
  const turns = readAiStudioTurns();
  const index = turns.findIndex((turn) => turn.key === lastKey && turn.role === 'model');
  if (index < 0) return null;
  let start = index;
  while (start > 0 && turns[start - 1].role === 'model') start -= 1;
  return turns.slice(start, index + 1);
}

export function readLatestReply(): AiStudioTurn[] {
  const turns = readAiStudioTurns();
  const last = turns.at(-1);
  return last?.role === 'model' ? (readReplyEndingAt(last.key) ?? []) : [];
}

export function isThoughtTurn(turn: AiStudioTurn): boolean {
  return (
    turn.element.classList.contains('thought-activity-host') ||
    (turn.element.querySelector('ms-agent-activity-steps') !== null &&
      turn.element.querySelector('ms-text-chunk, ms-image-chunk, ms-video-generation-gallery') ===
        null)
  );
}

export function replyMarkdown(reply: readonly AiStudioTurn[]): string {
  return reply
    .filter((turn) => !isThoughtTurn(turn))
    .flatMap((turn) => queryAll<HTMLElement>(turn.element, 'ms-prompt-chunk ms-text-chunk'))
    .map((chunk) => elementToMarkdown(chunk))
    .filter(Boolean)
    .join('\n\n');
}

/** Thought summaries (not raw reasoning): each step's title and, when shown, its text. */
export function replyThoughts(reply: readonly AiStudioTurn[]): string {
  const parts: string[] = [];
  for (const steps of reply.flatMap((turn) =>
    queryAll<HTMLElement>(turn.element, 'ms-agent-activity-steps'),
  )) {
    for (const item of queryAll<HTMLElement>(steps, '.step-item')) {
      const title = normalizeForCompare(
        item.querySelector('.tool-primary')?.textContent ??
          item.querySelector('.tool-summary-row')?.textContent ??
          '',
      );
      if (title) parts.push(`### ${title}`);
      for (const detail of queryAll<HTMLElement>(item, 'ms-conversation-markdown')) {
        const text = elementToMarkdown(detail);
        if (text) parts.push(text);
      }
    }
  }
  return parts.join('\n\n');
}

function mediaSrc(element: HTMLImageElement | HTMLVideoElement): string {
  return (
    element.getAttribute('src')?.trim() ||
    element.querySelector('source')?.getAttribute('src')?.trim() ||
    ''
  );
}

export interface AiStudioMedia {
  readonly kind: 'img' | 'video';
  readonly element: HTMLImageElement | HTMLVideoElement;
  readonly src: string;
  readonly label: string;
  readonly controlRef: string;
}

export function readReplyMedia(reply: readonly AiStudioTurn[]): AiStudioMedia[] {
  const media: AiStudioMedia[] = [];
  for (const turn of reply) {
    const images = queryAll<HTMLImageElement>(turn.element, 'ms-image-chunk img');
    images.forEach((element, index) => {
      const src = mediaSrc(element);
      if (!src) return;
      const alt = normalizeForCompare(element.getAttribute('alt') ?? '');
      media.push({
        kind: 'img',
        element,
        src,
        label: alt || `image-${media.length + 1}`,
        controlRef: `aistudio:img:${turn.key}:${index}`,
      });
    });
    const videos = queryAll<HTMLVideoElement>(turn.element, 'ms-video-generation-gallery video');
    videos.forEach((element, index) => {
      const src = mediaSrc(element);
      if (!src) return;
      media.push({
        kind: 'video',
        element,
        src,
        label: `video-${media.length + 1}.mp4`,
        controlRef: `aistudio:video:${turn.key}:${index}`,
      });
    });
  }
  return media;
}

export function mediaCandidates(media: readonly AiStudioMedia[]): FileCandidate[] {
  return media.map((item) => ({ kind: 'media', label: item.label, controlRef: item.controlRef }));
}

// Music: no turns; the footer's player holds the latest song as a data: URL.

export interface AiStudioSong {
  readonly audio: HTMLAudioElement;
  readonly src: string;
  readonly title: string;
  /** Stable for one song, new for the next: the src is megabytes, so only its ends are hashed. */
  readonly key: string;
}

export function songKeyOf(src: string): string {
  return `music-${src.length.toString(36)}-${hashText(src.slice(0, 2048) + src.slice(-8192))}`;
}

export function readAiStudioSong(): AiStudioSong | null {
  const player = queryAll<HTMLElement>(document, 'ms-music-player').find(
    (el) => !isVoyagerUiElement(el),
  );
  const audio = player?.querySelector<HTMLAudioElement>('audio') ?? null;
  const src = audio?.getAttribute('src')?.trim() ?? '';
  if (!player || !audio || !src) return null;
  const title = normalizeForCompare(
    player.querySelector<HTMLInputElement>('input[aria-label="Song title"], input.song-title')
      ?.value ?? '',
  );
  return { audio, src, title, key: songKeyOf(src) };
}

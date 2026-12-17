/**
 * Read-only DOM and route helpers for Flow Music (`www.flowmusic.app`).
 */
import { readComposer } from '@/core/services/composer';
import { isEditable } from '@/core/services/composer/find';

import {
  isRendered,
  isVisuallyVisible,
  isVoyagerUiElement,
  normalizeForCompare,
  queryAll,
} from '../shared/domUtils';
import { buttonLabelText, isButtonClickable } from '../shared/siteHelpers';

const CONV_ID_RE = /^\/(?:c|session|chat|track)\/([A-Za-z0-9_-]{1,128})$/i;
const SINGLE_SEG_RE = /^\/([A-Za-z0-9_-]{4,128})$/;

export const DEFAULT_FLOWMUSIC_CONVERSATION_ID = 'flowmusic-session';

/** Top-level app pages, never a conversation id. */
const APP_ROUTE_RE = /^(?:session|library|explore|search|settings|song)$/i;

export function readFlowMusicConversationId(pathname: string = location.pathname): string | null {
  const m = CONV_ID_RE.exec(pathname) ?? SINGLE_SEG_RE.exec(pathname);
  return m && !APP_ROUTE_RE.test(m[1]) ? m[1] : null;
}

/**
 * The chat parts of the redesigned (2026-12) single ongoing chat: one
 * `.chat-history-part` per message, `data-quote-role` "user" or "producer".
 */
const CHAT_PART_SELECTOR = '.chat-history-part[data-quote-role]';

export function readFlowMusicChatParts(): HTMLElement[] {
  const main = document.querySelector('main') ?? document;
  return queryAll<HTMLElement>(main, CHAT_PART_SELECTOR).filter(isRendered);
}

/**
 * `/` and `/session` redirect to the ongoing chat (`/session/<id>`), whose
 * history loads a moment later and resets the composer; nothing typed before
 * then survives.
 */
export function isFlowMusicChatSettled(): boolean {
  return readFlowMusicConversationId() !== null && readFlowMusicChatParts().length > 0;
}

export function flowMusicRouteMatches(
  expectedId: string,
  pathname: string = location.pathname,
): boolean {
  if (expectedId === DEFAULT_FLOWMUSIC_CONVERSATION_ID) return true;
  return readFlowMusicConversationId(pathname) === expectedId;
}

export function findFlowMusicComposerField(): HTMLElement | null {
  const selectors = [
    'textarea[aria-label="Chat message"]',
    'textarea[placeholder*="歌曲"]',
    'textarea[placeholder*="song" i]',
    'textarea[placeholder*="music" i]',
    'textarea',
    '[role="textbox"]',
  ];
  for (const sel of selectors) {
    for (const el of queryAll<HTMLElement>(document, sel)) {
      if (isEditable(el) && isRendered(el)) return el;
    }
  }
  return null;
}

export function flowMusicComposerRootOf(field: HTMLElement): HTMLElement {
  return (
    field.closest<HTMLElement>(
      '[data-prompt-box], form, .chat-composer, [data-testid*="composer"], .composer',
    ) ??
    field.parentElement ??
    field
  );
}

export function isFlowMusicComposerElement(target: Element): boolean {
  if (target.matches('textarea[aria-label="Chat message"], textarea, [role="textbox"]')) {
    return true;
  }
  return Boolean(target.closest('form, .chat-composer, [data-testid*="composer"]'));
}

export function readFlowMusicDraft(field: HTMLElement): string {
  return normalizeForCompare(readComposer(field));
}

export function findFlowMusicSendButton(field: HTMLElement): HTMLElement | null {
  const root = flowMusicComposerRootOf(field);
  for (const sel of [
    'button[aria-label="Send message"]',
    'button[aria-label*="发送"]',
    'button[aria-label*="Send" i]',
    'button[type="submit"]',
  ]) {
    const btn = queryAll<HTMLElement>(root, sel).find(
      (el) => isRendered(el) && !isFlowMusicStopButton(el),
    );
    if (btn) return btn;
  }
  return (
    queryAll<HTMLElement>(document, 'button[aria-label="Send message"]').find(
      (el) => isRendered(el) && !isFlowMusicStopButton(el),
    ) ?? null
  );
}

export function isFlowMusicStopButton(el: Element): boolean {
  return /^(?:stop|停止)$|\b(?:stop|cancel)\b.*\b(?:generating|generation|composing)\b|停止生成|取消生成/i.test(
    buttonLabelText(el),
  );
}

export function hasFlowMusicBusy(): boolean {
  const visible = (element: HTMLElement): boolean =>
    isVisuallyVisible(element) && !isVoyagerUiElement(element);
  if (
    queryAll<HTMLElement>(document, 'button').some((b) => visible(b) && isFlowMusicStopButton(b))
  ) {
    return true;
  }
  if (
    queryAll<HTMLElement>(
      document,
      'mat-progress-spinner, [aria-busy="true"], .generating, .loading-track, .animate-spin',
    ).some(visible)
  ) {
    return true;
  }
  // Playback seekbars also use role="progressbar"; require a generation/loading label.
  return queryAll<HTMLElement>(document, '[role="progressbar"]').some(
    (el) => visible(el) && /generat|compos|loading|生成|加载/i.test(buttonLabelText(el)),
  );
}

/**
 * The composer's Chat settings button. The exact label wins: the sidebar's
 * account button ("Settings menu") comes first in the document and also
 * contains "settings" (live 2026-12-09).
 */
export function findFlowMusicSettingsButton(): HTMLButtonElement | null {
  const exact = queryAll<HTMLButtonElement>(document, 'button[aria-label="Chat settings"]').find(
    isRendered,
  );
  if (exact) return exact;
  return (
    queryAll<HTMLButtonElement>(
      document,
      'button[aria-label*="chat settings" i], button[aria-label*="设置"]',
    ).find(isRendered) ?? null
  );
}

export function findFlowMusicFileInput(kind: 'audio' | 'image' | 'any'): HTMLInputElement | null {
  if (kind === 'audio') {
    const exact = document.querySelector<HTMLInputElement>(
      'input[type="file"][aria-label="Upload audio file"]',
    );
    if (exact) return exact;
  }
  if (kind === 'image') {
    const exact = document.querySelector<HTMLInputElement>(
      'input[type="file"][aria-label="Upload image file"]',
    );
    if (exact) return exact;
  }
  return queryAll<HTMLInputElement>(document, 'input[type="file"]')[0] ?? null;
}

export function readFlowMusicAttachmentChips(root: HTMLElement): HTMLElement[] {
  return queryAll<HTMLElement>(
    root,
    '.attachment-chip, [data-testid*="attachment"], [data-test-id*="attachment"], .file-chip, mat-chip-row',
  ).filter(isRendered);
}

export function readFlowMusicUserTurns(): HTMLElement[] {
  const parts = readFlowMusicChatParts();
  if (parts.length > 0) return parts.filter((p) => p.dataset.quoteRole === 'user');
  return queryAll<HTMLElement>(
    document,
    '[data-role="user"], [data-message-author="user"], .user-message, .message-user, [data-testid*="user-message"]',
  ).filter(isRendered);
}

export function readFlowMusicAssistantTurns(): HTMLElement[] {
  const parts = readFlowMusicChatParts();
  if (parts.length > 0) return parts.filter((p) => p.dataset.quoteRole === 'producer');
  return queryAll<HTMLElement>(
    document,
    '[data-role="assistant"], [data-message-author="assistant"], .assistant-message, .message-assistant, [data-testid*="assistant-message"]',
  ).filter(isRendered);
}

export function readTurnKey(el: Element, prefix: string, index: number): string {
  for (const attr of ['data-turn-key', 'data-message-id', 'id']) {
    const v = el.getAttribute(attr)?.trim();
    if (v) return v;
  }
  return `${prefix}-${index}`;
}

export function readAudioElements(scope?: ParentNode): HTMLAudioElement[] {
  const root = scope ?? document.querySelector('main') ?? document;
  return queryAll<HTMLAudioElement>(root, 'audio').filter((el) => {
    const src =
      el.getAttribute('src')?.trim() || el.querySelector('source')?.getAttribute('src')?.trim();
    return Boolean(src) && (isRendered(el) || el.isConnected);
  });
}

export function readAudioSrc(audio: HTMLAudioElement): string {
  return (
    audio.currentSrc?.trim() ||
    audio.getAttribute('src')?.trim() ||
    audio.querySelector('source')?.getAttribute('src')?.trim() ||
    ''
  );
}

export interface FlowMusicTrackCard {
  readonly title: string;
  readonly description: string;
  readonly card: HTMLElement;
  readonly playButton: HTMLElement;
}

/**
 * Live Flow Music (`/session/<uuid>`) renders generated tracks as cards with
 * `button[aria-label^="Play "]` instead of `<audio>` or `<article>` elements.
 */
export function readFlowMusicTrackCards(root: ParentNode = document): FlowMusicTrackCard[] {
  const results: FlowMusicTrackCard[] = [];
  const seen = new Map<HTMLElement, Set<string>>();
  // The bottom player sits outside <main> and keeps showing the last track played,
  // often one from another session.
  const scope = root === document ? (document.querySelector('main') ?? document) : root;

  for (const playButton of queryAll<HTMLElement>(scope, 'button[aria-label^="Play "]')) {
    if (!isVisuallyVisible(playButton) || isVoyagerUiElement(playButton)) continue;
    const rawLabel = playButton.getAttribute('aria-label') ?? '';
    const title = normalizeForCompare(rawLabel.replace(/^Play\s+/i, ''));
    // The bottom player's "Play previous track" / "Play next track" are not tracks.
    if (!title || /^(previous|next) track$/i.test(title)) continue;

    const card =
      playButton.closest<HTMLElement>('div.group') ??
      playButton.parentElement?.parentElement ??
      playButton.parentElement ??
      playButton;

    let titles = seen.get(card);
    if (titles?.has(title)) continue;
    if (!titles) {
      titles = new Set<string>();
      seen.set(card, titles);
    }
    titles.add(title);

    const clone = card.cloneNode(true) as HTMLElement;
    for (const noise of clone.querySelectorAll(
      'button, svg, mat-icon, gem-icon, [aria-hidden="true"]',
    )) {
      noise.remove();
    }
    let description = normalizeForCompare(clone.textContent ?? '');
    if (description.toLowerCase().startsWith(title.toLowerCase())) {
      description = description
        .slice(title.length)
        .replace(/^[\s·•\-:|–—]+/, '')
        .trim();
    }
    // The bottom player repeats the playing track with only its clock ("0:000:00").
    if (/^[\d:\s]*$/.test(description) && results.some((r) => r.title === title)) continue;

    results.push({ title, description, card, playButton });
  }

  return results;
}

export interface FlowMusicSongLink {
  readonly songId: string;
  readonly title: string;
  /** The track's audio address the page itself loaded, or null when it has not loaded it. */
  readonly audioUrl: string | null;
  readonly element: HTMLAnchorElement;
}

const SONG_ID_SOURCE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const SONG_HREF_RE = new RegExp(`^/song/(${SONG_ID_SOURCE})(?:[/?#]|$)`, 'i');
export const FLOW_MUSIC_SONG_REF_RE = new RegExp(`^fm:song:(${SONG_ID_SOURCE})$`, 'i');
const AUDIO_FILE_RE = /^(.+)\.(?:m4a|mp3|wav|ogg|aac)$/i;

/**
 * The audio address the page loaded for `songId`: an HTTPS resource whose file
 * name is the song's id. Never an address built from the id, which the page did
 * not supply.
 */
function observedSongAudioUrl(songId: string): string | null {
  const entries =
    typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function'
      ? performance.getEntriesByType('resource')
      : [];
  const wanted = songId.toLowerCase();
  for (const entry of entries) {
    let url: URL;
    try {
      url = new URL(entry.name);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:') continue;
    const file = url.pathname.split('/').pop() ?? '';
    if (AUDIO_FILE_RE.exec(file)?.[1]?.toLowerCase() === wanted) return url.href;
  }
  // A track not played yet: Flow Music serves every song at this address
  // (live 2026-12-10, two songs: /clips/<songId>.m4a, audio/mp4).
  return `https://media.flowmusic.app/clips/${wanted}.m4a`;
}

/**
 * Live Flow Music sessions render track links (`a[href^="/song/<uuid>"]`) while
 * playing audio via detached media/Web Audio rather than DOM `<audio>` tags.
 */
export function readFlowMusicSongLinks(scope: ParentNode = document): FlowMusicSongLink[] {
  const results: FlowMusicSongLink[] = [];
  const seen = new Set<string>();
  const main =
    scope === document ? (document.querySelector<HTMLElement>('main') ?? document) : scope;
  // Never the bottom player's link outside <main>: it is the last track played.
  for (const anchor of queryAll<HTMLAnchorElement>(main, 'a[href^="/song/"]')) {
    if (!isRendered(anchor) || isVoyagerUiElement(anchor)) continue;
    const href = anchor.getAttribute('href')?.trim() ?? '';
    const match = SONG_HREF_RE.exec(href);
    if (!match) continue;
    const songId = match[1];
    if (seen.has(songId)) continue;
    seen.add(songId);
    const title =
      normalizeForCompare(anchor.textContent ?? '') ||
      normalizeForCompare(anchor.getAttribute('aria-label') ?? '') ||
      `Track ${results.length + 1}`;
    results.push({
      songId,
      title,
      audioUrl: observedSongAudioUrl(songId),
      element: anchor,
    });
  }

  return results;
}

export { isButtonClickable };

/** The redesigned chat's user part `key` names: its `data-turn-key`, or `fm-user-<index>` before it had one. */
export function findFlowMusicUserPart(key: string): HTMLElement | null {
  const users = readFlowMusicChatParts().filter((p) => p.dataset.quoteRole === 'user');
  const byKey = users.find((u, i) => readTurnKey(u, 'fm-user', i) === key);
  if (byKey) return byKey;
  const indexed = /^fm-user-(\d+)$/.exec(key);
  return indexed ? (users[Number(indexed[1])] ?? null) : null;
}

/** The producer parts answering `user`: every one after it, up to the next user part. */
export function readFlowMusicReplyParts(user: HTMLElement): HTMLElement[] {
  const parts = readFlowMusicChatParts();
  const from = parts.indexOf(user);
  if (from < 0) return [];
  const reply: HTMLElement[] = [];
  for (const part of parts.slice(from + 1)) {
    if (part.dataset.quoteRole === 'user') break;
    if (part.dataset.quoteRole === 'producer') reply.push(part);
  }
  return reply;
}

/** The whole reply a producer part belongs to: the producer parts between two user parts. */
export function readFlowMusicReplyGroup(part: HTMLElement): HTMLElement[] {
  const parts = readFlowMusicChatParts();
  const at = parts.indexOf(part);
  if (at < 0) return [part];
  let from = at;
  while (from > 0 && parts[from - 1].dataset.quoteRole !== 'user') from -= 1;
  let to = at;
  while (to < parts.length - 1 && parts[to + 1].dataset.quoteRole !== 'user') to += 1;
  return parts.slice(from, to + 1).filter((p) => p.dataset.quoteRole === 'producer');
}

/** A producer part still working: a spinner, a pulse or a busy flag inside it. */
export function hasFlowMusicPartBusy(part: HTMLElement): boolean {
  return queryAll<HTMLElement>(
    part,
    '[aria-busy="true"], [role="progressbar"], .animate-spin, .animate-pulse, [data-status="generating"], [data-generating="true"]',
  ).some((el) => isVisuallyVisible(el) && !isVoyagerUiElement(el));
}

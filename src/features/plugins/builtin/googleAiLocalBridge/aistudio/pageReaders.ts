import {
  own,
  readAiStudioPromptId,
  isAiStudioRunButtonBusy,
} from '@/features/conversation/aistudio/page';

/**
 * Read-only route, shell and composer helpers for AI Studio
 * (`aistudio.google.com`). Every locator is scoped to AI Studio's own `ms-*`
 * elements: Voyager injects textareas and buttons of its own into this page.
 */
import { isEnabledButton, isRendered, normalizeForCompare } from '../shared/domUtils';
export { readAiStudioPromptId, isAiStudioRunButtonBusy };
export {
  isAiStudioMusicPage,
  findAiStudioComposerField,
  aiStudioComposerRootOf,
  isAiStudioComposerElement,
  findAiStudioRunButton,
  isAiStudioRunning,
} from '@/features/conversation/aistudio/page';

/**
 * Placeholder ids for runs the page has no id for at send time: a new chat
 * gets its `/prompts/<id>` a few seconds after its reply, and a music session
 * never gets one. `composer.send` marks them `ephemeral`.
 */
export const AISTUDIO_NEW_CHAT_ID = 'aistudio-new-chat';
export const AISTUDIO_MUSIC_ID = 'aistudio-music';

const NEW_PAGE_RE = /^\/(?:prompts\/new_chat|new_[a-z_]+)\/?$/;

/** `/prompts/new_chat`, `/new_music` and the other unsaved playground pages. */
export function isAiStudioNewPage(pathname: string = location.pathname): boolean {
  return NEW_PAGE_RE.test(pathname);
}

export function isAiStudioPlaceholderId(id: string): boolean {
  return id === AISTUDIO_NEW_CHAT_ID || id === AISTUDIO_MUSIC_ID;
}

/**
 * Whether the tab still shows the conversation `expected` names. A new
 * chat's placeholder also matches the `/prompts/<id>` it is saved as.
 */
export function aiStudioRouteMatches(
  expected: string,
  pathname: string = location.pathname,
): boolean {
  if (expected === AISTUDIO_MUSIC_ID) return isAiStudioNewPage(pathname);
  if (expected === AISTUDIO_NEW_CHAT_ID) {
    return isAiStudioNewPage(pathname) || readAiStudioPromptId(pathname) !== null;
  }
  return readAiStudioPromptId(pathname) === expected;
}

/** Route guard: a new page may redirect (`new_chat` → `new_music`) or be saved as `/prompts/<id>`. */
export function aiStudioSameRoute(allowed: ReadonlySet<string>, pathname: string): boolean {
  if (![...allowed].some((route) => isAiStudioNewPage(route))) return false;
  return isAiStudioNewPage(pathname) || readAiStudioPromptId(pathname) !== null;
}

/** The music page's empty state: its title button mounts the composer when clicked. */
export function findAiStudioMusicRevealButton(): HTMLElement | null {
  return (
    own<HTMLElement>(document, 'ms-model-empty-state button[data-testid="text-input"]').find(
      isRendered,
    ) ?? null
  );
}

export function readAiStudioDraft(field: HTMLTextAreaElement): string {
  return normalizeForCompare(field.value);
}

export function isAiStudioRunEnabled(button: HTMLElement | null): button is HTMLElement {
  return Boolean(
    button && isRendered(button) && isEnabledButton(button) && !isAiStudioRunButtonBusy(button),
  );
}

/** Logged in: the account switcher names a Google account. */
export function isAiStudioSignedIn(): boolean {
  return own<HTMLElement>(document, 'ms-account-switcher button[aria-label]').some((button) =>
    /^Google Account:/i.test(button.getAttribute('aria-label') ?? ''),
  );
}

/**
 * Text of a paywall or paid-key callout, which AI Studio renders into these
 * hosts (both are present and empty for a free run); null when they are empty.
 */
export function readAiStudioPaymentGate(): string | null {
  for (const host of own<HTMLElement>(document, 'ms-payment-gate-view, ms-paid-api-key-callout')) {
    if (!isRendered(host)) continue;
    const text = normalizeForCompare(host.textContent ?? '');
    if (text) return text.slice(0, 300);
  }
  return null;
}

/** A snack bar's text (AI Studio reports run errors there), or null. */
export function readAiStudioSnackBar(): string | null {
  const bar = own<HTMLElement>(document, 'mat-snack-bar-container').find(isRendered);
  const text = bar ? normalizeForCompare(bar.textContent ?? '') : '';
  return text ? text.slice(0, 300) : null;
}

export interface AiStudioModelView {
  readonly title: string;
  readonly id: string | null;
}

/** The model card in the run settings: its title and id (`gemini-4-neon`). */
export function readAiStudioModel(): AiStudioModelView | null {
  const card = own<HTMLElement>(document, 'ms-model-selector button').find(isRendered);
  if (!card) return null;
  const idEl =
    card.querySelector('[data-test-id="model-name"]') ?? card.querySelectorAll('.subtitle')[0];
  const title = normalizeForCompare(card.querySelector('.title')?.textContent ?? '');
  const id = normalizeForCompare(idEl?.textContent ?? '') || null;
  return { title: title || id || '', id };
}

export function findAiStudioModelCard(): HTMLElement | null {
  return own<HTMLElement>(document, 'ms-model-selector button').find(isRendered) ?? null;
}

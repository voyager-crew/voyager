/**
 * Read-only route, shell and composer helpers for AI Studio
 * (`aistudio.google.com`). Every locator is scoped to AI Studio's own `ms-*`
 * elements: Voyager injects textareas and buttons of its own into this page.
 */
import {
  isEnabledButton,
  isRendered,
  isVoyagerUiElement,
  normalizeForCompare,
  queryAll,
} from '../shared/domUtils';
import { cleanTextWithoutIcons } from '../shared/siteHelpers';

/**
 * Placeholder ids for runs the page has no id for at send time: a new chat
 * gets its `/prompts/<id>` a few seconds after its reply, and a music session
 * never gets one. `composer.send` marks them `ephemeral`.
 */
export const AISTUDIO_NEW_CHAT_ID = 'aistudio-new-chat';
export const AISTUDIO_MUSIC_ID = 'aistudio-music';

const PROMPT_ID_RE = /^\/prompts\/([A-Za-z0-9_-]{8,128})\/?$/;
const NEW_PAGE_RE = /^\/(?:prompts\/new_chat|new_[a-z_]+)\/?$/;

/** The saved prompt's id in `/prompts/<id>`; null on a new chat or music page. */
export function readAiStudioPromptId(pathname: string = location.pathname): string | null {
  const id = PROMPT_ID_RE.exec(pathname)?.[1] ?? null;
  return id === 'new_chat' ? null : id;
}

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

function own<T extends Element>(root: ParentNode, selector: string): T[] {
  return queryAll<T>(root, selector).filter((el) => !isVoyagerUiElement(el));
}

export function isAiStudioMusicPage(): boolean {
  return document.querySelector('ms-music-prompt') !== null;
}

const CHAT_FIELD = 'ms-prompt-box textarea[formcontrolname="promptText"]';
const MUSIC_FIELD =
  'ms-music-component[data-testid="main-prompt-container"] ms-music-text-input textarea';

export function findAiStudioComposerField(): HTMLTextAreaElement | null {
  for (const selector of [MUSIC_FIELD, CHAT_FIELD]) {
    const field = own<HTMLTextAreaElement>(document, selector).find(isRendered);
    if (field) return field;
  }
  return null;
}

export function aiStudioComposerRootOf(field: HTMLElement): HTMLElement {
  return (
    field.closest<HTMLElement>('ms-prompt-box, ms-music-component') ?? field.parentElement ?? field
  );
}

export function isAiStudioComposerElement(target: Element): boolean {
  return (
    !isVoyagerUiElement(target) &&
    target.closest('ms-prompt-box, ms-music-component[data-testid="main-prompt-container"]') !==
      null
  );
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

export function findAiStudioRunButton(root: ParentNode = document): HTMLElement | null {
  return own<HTMLElement>(root, 'ms-run-button button').find(isRendered) ?? null;
}

/** The run button shows a spinner and "Stop" / "Stop composing" while a run goes. */
export function isAiStudioRunButtonBusy(button: Element): boolean {
  const icons = queryAll<Element>(button, '.material-symbols-outlined, [class*="symbol"]');
  if (icons.some((icon) => normalizeForCompare(icon.textContent ?? '') === 'progress_activity')) {
    return true;
  }
  return /^stop\b/i.test(cleanTextWithoutIcons(button));
}

export function isAiStudioRunning(): boolean {
  return own<HTMLElement>(document, 'ms-run-button button').some(
    (button) => isRendered(button) && isAiStudioRunButtonBusy(button),
  );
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

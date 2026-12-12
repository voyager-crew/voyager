import { isRendered, isVoyagerUiElement, queryAll } from '@/core/utils/renderedElements';
import { cleanTextWithoutIcons, normalizeForCompare } from '@/core/utils/visibleText';

const PROMPT_ID_RE = /^\/prompts\/([A-Za-z0-9_-]{8,128})\/?$/;
/** The saved prompt's id in `/prompts/<id>`; null on a new chat or music page. */
export function readAiStudioPromptId(pathname: string = location.pathname): string | null {
  const id = PROMPT_ID_RE.exec(pathname)?.[1] ?? null;
  return id === 'new_chat' ? null : id;
}

export function own<T extends Element>(root: ParentNode, selector: string): T[] {
  return queryAll<T>(root, selector).filter((el) => !isVoyagerUiElement(el));
}

export function isAiStudioMusicPage(): boolean {
  return document.querySelector('ms-music-prompt') !== null;
}

const CHAT_FIELD = 'ms-prompt-box textarea[formcontrolname="promptText"]';
const MUSIC_FIELD =
  'ms-music-component[data-testid="main-prompt-container"] ms-music-text-input textarea';

export function findAiStudioComposerField(doc: Document = document): HTMLTextAreaElement | null {
  for (const selector of [MUSIC_FIELD, CHAT_FIELD]) {
    const field = own<HTMLTextAreaElement>(doc, selector).find(isRendered);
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

export function isAiStudioRunning(doc: Document = document): boolean {
  return own<HTMLElement>(doc, 'ms-run-button button').some(
    (button) => isRendered(button) && isAiStudioRunButtonBusy(button),
  );
}

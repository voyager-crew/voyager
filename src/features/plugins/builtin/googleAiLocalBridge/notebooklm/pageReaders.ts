/**
 * Read-only DOM and route helpers for NotebookLM (`notebook.google.com` / `notebooklm.google.com`).
 */
import { readComposer } from '@/core/services/composer';
import { isEditable } from '@/core/services/composer/find';
import { NOTEBOOK_ID_PATTERN, type ProjectFile } from '@/features/bridge/protocol';

import { isRendered, isVisuallyVisible, normalizeForCompare, queryAll } from '../shared/domUtils';
import { buttonLabelText, isButtonClickable } from '../shared/siteHelpers';

const NOTEBOOK_PATH_RE =
  /\/notebook\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_-]{1,128})/i;

export function readNotebookLmId(pathname: string = location.pathname): string | null {
  const m = NOTEBOOK_PATH_RE.exec(pathname);
  return m ? m[1] : null;
}

export function isNotebookUuid(id: string): boolean {
  return NOTEBOOK_ID_PATTERN.test(id);
}

export function isNotebookLmHomePage(): boolean {
  if (readNotebookLmId() !== null) return false;
  return Boolean(
    queryAll<HTMLElement>(document, 'welcome-page, project-grid').some(isRendered) ||
    findNewNotebookButton(),
  );
}

export function findNewNotebookButton(): HTMLButtonElement | null {
  const explicit = queryAll<HTMLButtonElement>(
    document,
    'button[aria-label="新建笔记本"], button[aria-label*="New notebook" i]',
  ).find(isRendered);
  if (explicit) return explicit;
  return (
    queryAll<HTMLButtonElement>(document, 'button').find((btn) => {
      if (!isRendered(btn)) return false;
      return /新建笔记本|new\s*notebook/i.test(buttonLabelText(btn));
    }) ?? null
  );
}

export function findNotebookLmComposerField(): HTMLElement | null {
  const selectors = [
    'query-box textarea[aria-label="查询框"]',
    'query-box textarea',
    'textarea[aria-label*="Query" i]',
    'textarea[aria-label*="查询"]',
    'chat-panel textarea',
    'textarea',
  ];
  for (const sel of selectors) {
    for (const el of queryAll<HTMLElement>(document, sel)) {
      if (isEditable(el) && isRendered(el)) return el;
    }
  }
  return null;
}

export function notebookComposerRootOf(field: HTMLElement): HTMLElement {
  return field.closest<HTMLElement>('query-box, chat-panel, form') ?? field.parentElement ?? field;
}

export function isNotebookLmComposerElement(target: Element): boolean {
  if (target.closest('query-box, chat-panel')) return true;
  return target.matches('textarea[aria-label="查询框"], textarea');
}

export function readNotebookLmDraft(field: HTMLElement): string {
  return normalizeForCompare(readComposer(field));
}

export function findNotebookLmSendButton(field: HTMLElement): HTMLElement | null {
  const root = notebookComposerRootOf(field);
  for (const sel of [
    'button[aria-label="提交"]',
    'button[aria-label*="Submit" i]',
    'button[aria-label*="Send" i]',
    'button[aria-label*="提交"]',
    'button[type="submit"]',
  ]) {
    const btn = queryAll<HTMLElement>(root, sel).find(
      (el) => isRendered(el) && !isNotebookLmStopButton(el),
    );
    if (btn) return btn;
  }
  return null;
}

export function isNotebookLmStopButton(el: Element): boolean {
  return /\bstop\b|停止/i.test(buttonLabelText(el));
}

export function hasNotebookLmBusy(): boolean {
  const queryBox = document.querySelector('query-box');
  if (
    queryBox &&
    queryAll<HTMLElement>(queryBox, 'button').some(
      (b) => isVisuallyVisible(b) && isNotebookLmStopButton(b),
    )
  ) {
    return true;
  }
  const chatScope = document.querySelector('chat-panel') ?? document.body;
  return queryAll<HTMLElement>(
    chatScope,
    '[role="progressbar"], mat-progress-spinner, mat-progress-bar, [aria-busy="true"], .loading-response',
  ).some(isVisuallyVisible);
}

export function findAddSourceButton(): HTMLButtonElement | null {
  const explicit = queryAll<HTMLButtonElement>(
    document,
    'button[aria-label="添加来源"], button[aria-label*="Add source" i], button[aria-label*="Add sources" i]',
  ).find(isRendered);
  if (explicit) return explicit;
  return (
    queryAll<HTMLButtonElement>(document, 'button').find(
      (b) => isRendered(b) && /添加来源|add\s*sources?/i.test(buttonLabelText(b)),
    ) ?? null
  );
}

export function findNotebookSourceFileInput(): HTMLInputElement | null {
  return (
    queryAll<HTMLInputElement>(
      document,
      'source-picker input[type="file"], input[type="file"]',
    )[0] ?? null
  );
}

export function hasNotebookSourceUploadBusy(): boolean {
  const picker =
    document.querySelector('source-picker, source-panel, .source-list') ?? document.body;
  return queryAll<HTMLElement>(
    picker,
    '[role="progressbar"], mat-progress-spinner, mat-progress-bar, [data-uploading="true"], .uploading',
  ).some(isRendered);
}

export function readNotebookSourceFiles(): ProjectFile[] {
  const selectors = [
    '.source-item',
    'source-list-item',
    '.single-source-container',
    '[data-source-id]',
    '[data-test-id*="source-item"]',
  ];
  const seen = new Set<string>();
  const files: ProjectFile[] = [];
  for (const el of queryAll<HTMLElement>(document, selectors.join(', '))) {
    if (!isRendered(el)) continue;
    const titleEl = el.querySelector('.source-title, .title, [data-test-id="source-title"]') ?? el;
    const name = normalizeForCompare(titleEl.textContent ?? '');
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const timeEl = el.querySelector('time');
    files.push({
      name,
      uploadedAt: timeEl?.getAttribute('datetime')?.trim() ?? null,
    });
  }
  return files;
}

export function readNotebookUserTurns(): HTMLElement[] {
  const scope = document.querySelector('chat-panel') ?? document.body;
  return queryAll<HTMLElement>(
    scope,
    '[data-role="user"], .from-user-container, .user-message, .chat-message-user',
  ).filter(isRendered);
}

export function readNotebookAssistantTurns(): HTMLElement[] {
  const scope = document.querySelector('chat-panel') ?? document.body;
  return queryAll<HTMLElement>(
    scope,
    '[data-role="assistant"], .to-user-container, .assistant-message, .chat-message-assistant',
  ).filter(isRendered);
}

export function readNotebookTurnKey(el: Element, prefix: string, index: number): string {
  for (const attr of ['data-turn-key', 'data-message-id', 'id']) {
    const v = el.getAttribute(attr)?.trim();
    if (v) return v;
  }
  return `${prefix}-${index}`;
}

export interface NotebookStudioAudioCard {
  readonly title: string;
  readonly playButton: HTMLElement;
  readonly card: HTMLElement;
  /** The card's own menu button, whose menu holds its Download item. */
  readonly moreButton: HTMLElement | null;
  /** The card already shows a media element or download control of its own. */
  readonly hasOwnDownload: boolean;
}

export const STUDIO_ARTIFACT_CARD_SELECTOR =
  'artifact-library-item, [data-testid="artifact-item"], .artifact-item-button, .artifact-card, [data-artifact-id], artifact-library > *';
const STUDIO_CARD_DOWNLOADS =
  'audio, video, a[download], button[aria-label*="Download" i], button[aria-label*="下载"]';
const MORE_LABEL_RE = /更多|more_vert|\bmore\b/i;
const DOWNLOAD_LABEL_RE = /下载|\bdownload\b|file_download/i;
const MENU_PANELS = '[role="menu"]';
const MENU_ITEMS = '[role="menuitem"]';

function labelOf(el: Element): string {
  return `${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`;
}

function findCardMoreButton(card: HTMLElement, playButton: HTMLElement): HTMLElement | null {
  const buttons = queryAll<HTMLElement>(card, 'button').filter(
    (b) => b !== playButton && isRendered(b),
  );
  const byLabel = buttons.find((b) => MORE_LABEL_RE.test(labelOf(b)));
  if (byLabel) return byLabel;
  // Other languages: the card's only menu trigger.
  const popups = buttons.filter((b) =>
    /^(?:menu|true)$/i.test(b.getAttribute('aria-haspopup') ?? ''),
  );
  return popups.length === 1 ? popups[0] : null;
}

/** Menu panels open on the page right now. */
export function readOpenMenuPanels(): HTMLElement[] {
  return queryAll<HTMLElement>(document, MENU_PANELS).filter(isRendered);
}

/**
 * The menu `trigger` opened: the panel its `aria-controls` names, or else the one
 * panel that was not open before the click. Never a menu found elsewhere.
 */
export function findMenuOpenedBy(
  trigger: HTMLElement,
  panelsBefore: ReadonlySet<HTMLElement>,
): HTMLElement | null {
  const panelId = trigger.getAttribute('aria-controls')?.trim();
  if (panelId) {
    const panel = document.getElementById(panelId);
    return panel instanceof HTMLElement && isRendered(panel) ? panel : null;
  }
  const opened = readOpenMenuPanels().filter((panel) => !panelsBefore.has(panel));
  return opened.length === 1 ? opened[0] : null;
}

/** The Download item of a menu panel, when it has exactly one. */
export function findMenuDownloadItem(panel: HTMLElement): HTMLElement | null {
  const items = queryAll<HTMLElement>(panel, MENU_ITEMS).filter(
    (item) => isRendered(item) && DOWNLOAD_LABEL_RE.test(labelOf(item)),
  );
  return items.length === 1 ? items[0] : null;
}

function isStudioPlayButton(el: HTMLElement): boolean {
  const label = `${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`;
  return /播放|play_arrow|\bplay\b/i.test(label) && !/停止|stop/i.test(label);
}

export function readStudioArtifacts(): {
  elements: HTMLElement[];
  media: HTMLMediaElement[];
  downloads: HTMLElement[];
  audioCards: NotebookStudioAudioCard[];
} {
  const studio = document.querySelector('artifact-library, studio-panel') ?? document;
  const audioCards: NotebookStudioAudioCard[] = [];
  const seenCards = new Set<HTMLElement>();
  for (const btn of queryAll<HTMLElement>(studio, 'button').filter(
    (el) => isRendered(el) && isStudioPlayButton(el),
  )) {
    const card =
      btn.closest<HTMLElement>(STUDIO_ARTIFACT_CARD_SELECTOR) ?? btn.parentElement ?? btn;
    if (seenCards.has(card)) continue;
    seenCards.add(card);
    const titleEl = card.querySelector('.artifact-title, .artifact-name, h3, h4');
    let title = normalizeForCompare(titleEl?.textContent ?? '');
    if (!title) {
      const clone = card.cloneNode(true) as HTMLElement;
      for (const noise of clone.querySelectorAll('button, mat-icon, svg')) noise.remove();
      title = normalizeForCompare(clone.textContent ?? '')
        .replace(/^(?:audio_spark|未读|unread)\s*/gi, '')
        .split(/\s*·\s*/)[0]
        .trim();
    }
    audioCards.push({
      title: (title || `NotebookLM audio ${audioCards.length + 1}`).slice(0, 200),
      playButton: btn,
      card,
      moreButton: findCardMoreButton(card, btn),
      hasOwnDownload: card.querySelector(STUDIO_CARD_DOWNLOADS) !== null,
    });
  }
  return {
    elements: queryAll<HTMLElement>(studio, STUDIO_ARTIFACT_CARD_SELECTOR).filter(isRendered),
    media: queryAll<HTMLMediaElement>(studio, 'audio, video').filter((el) => {
      const src =
        el.getAttribute('src')?.trim() || el.querySelector('source')?.getAttribute('src')?.trim();
      return Boolean(src) && (isRendered(el) || el.isConnected);
    }),
    downloads: queryAll<HTMLElement>(
      studio,
      'a[download], button[aria-label*="Download" i], button[aria-label*="下载"]',
    ).filter(isRendered),
    audioCards,
  };
}

export { isButtonClickable };

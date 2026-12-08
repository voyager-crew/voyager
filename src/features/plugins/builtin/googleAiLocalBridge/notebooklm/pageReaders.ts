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

export function readStudioArtifacts(): {
  elements: HTMLElement[];
  media: HTMLMediaElement[];
  downloads: HTMLElement[];
} {
  const studio = document.querySelector('artifact-library, studio-panel') ?? document;
  return {
    elements: queryAll<HTMLElement>(
      studio,
      'artifact-library > *, .artifact-card, [data-artifact-id]',
    ).filter(isRendered),
    media: queryAll<HTMLMediaElement>(studio, 'audio, video').filter((el) => {
      const src =
        el.getAttribute('src')?.trim() || el.querySelector('source')?.getAttribute('src')?.trim();
      return Boolean(src) && (isRendered(el) || el.isConnected);
    }),
    downloads: queryAll<HTMLElement>(
      studio,
      'a[download], button[aria-label*="Download" i], button[aria-label*="下载"]',
    ).filter(isRendered),
  };
}

export { isButtonClickable };

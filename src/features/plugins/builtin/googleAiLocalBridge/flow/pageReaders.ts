/**
 * Read-only DOM and route helpers for Google Flow (`flow.google.com`).
 */
import { readComposer } from '@/core/services/composer';
import { isEditable } from '@/core/services/composer/find';
import { NOTEBOOK_ID_PATTERN } from '@/features/bridge/protocol';

import {
  isRendered,
  isVisuallyVisible,
  isVoyagerUiElement,
  normalizeForCompare,
  queryAll,
} from '../shared/domUtils';
import { buttonLabelText, isButtonClickable } from '../shared/siteHelpers';

const PROJECT_PATH_RE = /\/project\/([A-Za-z0-9_-]{1,128})/i;

export function readFlowProjectId(pathname: string = location.pathname): string | null {
  const match = PROJECT_PATH_RE.exec(pathname);
  return match ? match[1] : null;
}

export function isFlowProjectUuid(id: string): boolean {
  return NOTEBOOK_ID_PATTERN.test(id);
}

export function isFlowHomePage(): boolean {
  if (readFlowProjectId() !== null) return false;
  return Boolean(
    queryAll<HTMLElement>(document, 'flow-home-page, flow-projects-page, flow-projects-grid').some(
      isRendered,
    ) || findFlowNewProjectButton(),
  );
}

export function findFlowNewProjectButton(): HTMLButtonElement | null {
  for (const btn of queryAll<HTMLButtonElement>(document, 'button, a[role="button"]')) {
    if (!isRendered(btn)) continue;
    const label = buttonLabelText(btn);
    if (/^(?:新建项目|new\s*project)$/i.test(label) || /新建项目|new\s*project/i.test(label)) {
      return btn;
    }
  }
  return null;
}

/**
 * The home page's "Projects" tab. Since the late-2026 redesign the home opens on
 * "Quick Flows", and the project grid with "New project" renders only under this tab.
 */
export function findFlowProjectsTab(): HTMLElement | null {
  for (const tab of queryAll<HTMLElement>(document, '[role="tab"]')) {
    if (!isRendered(tab) || isVoyagerUiElement(tab)) continue;
    if (/^(?:projects|项目)$/i.test(buttonLabelText(tab))) return tab;
  }
  return null;
}

export function findFlowChangelogDialog(): HTMLElement | null {
  for (const dialog of queryAll<HTMLElement>(
    document,
    '[role="dialog"], mat-dialog-container, .changelog-dialog',
  )) {
    if (!isRendered(dialog)) continue;
    const text = normalizeForCompare(dialog.textContent ?? '');
    if (/最新资讯|what'?s\s*new|开始使用|get\s*started/i.test(text)) return dialog;
  }
  return null;
}

export function findFlowComposerField(): HTMLElement | null {
  const candidates = [
    'textarea[placeholder*="创作"]',
    'textarea[aria-label*="创作"]',
    'textarea[placeholder*="create" i]',
    '[role="textbox"]',
    '[contenteditable="true"]',
    'textarea',
  ];
  for (const selector of candidates) {
    for (const el of queryAll<HTMLElement>(document, selector)) {
      if (el.closest('[role="dialog"], mat-dialog-container')) continue;
      if (isVoyagerUiElement(el)) continue;
      if (isEditable(el) && isRendered(el)) return el;
    }
  }
  return null;
}

export function flowComposerRootOf(field: HTMLElement): HTMLElement {
  return (
    field.closest<HTMLElement>(
      'flow-base-prompt-box, flow-composer, .composer-container, [data-test-id*="composer"], .prompt-bar, form',
    ) ??
    field.parentElement ??
    field
  );
}

export function isFlowComposerElement(target: Element): boolean {
  if (
    target.closest(
      'flow-base-prompt-box, flow-composer, .composer-container, [data-test-id*="composer"], .prompt-bar',
    )
  ) {
    return true;
  }
  return target.matches('textarea, [role="textbox"], [contenteditable="true"]');
}

export function readFlowDraft(field: HTMLElement): string {
  return normalizeForCompare(readComposer(field));
}

export function findFlowSettingsTrigger(): HTMLButtonElement | null {
  const isFlowBtn = (btn: Element): btn is HTMLButtonElement =>
    btn instanceof HTMLButtonElement && isVisuallyVisible(btn) && !isVoyagerUiElement(btn);

  for (const selector of [
    'button[aria-label="设置触发器"]',
    'button[aria-label*="settings trigger" i]',
  ]) {
    const match = queryAll<HTMLButtonElement>(document, selector).find(isFlowBtn);
    if (match) return match;
  }

  const field = findFlowComposerField();
  const root = field ? flowComposerRootOf(field) : document;
  const modelOrCropRe = /nano\s*banana|omni|veo|crop_16_9|crop_9_16/i;
  for (const scope of root === document ? [document] : [root, document]) {
    const match = queryAll<HTMLButtonElement>(scope, 'button').find(
      (btn) =>
        isFlowBtn(btn) &&
        (modelOrCropRe.test(normalizeForCompare(btn.textContent ?? '')) ||
          modelOrCropRe.test(buttonLabelText(btn))),
    );
    if (match) return match;
  }

  // The page header has its own "Settings" (view settings): never the composer's.
  const fallback = queryAll<HTMLButtonElement>(
    document,
    'button[aria-label*="settings" i], button[aria-label*="设置"]',
  ).find((btn) => isFlowBtn(btn) && !btn.closest('header'));
  if (fallback) return fallback;

  return (
    queryAll<HTMLButtonElement>(root, 'button').find((btn) => {
      if (!isFlowBtn(btn)) return false;
      const icon = btn.querySelector('mat-icon');
      const iconText = normalizeForCompare(
        (icon?.getAttribute('fonticon') ?? icon?.textContent ?? '').toLowerCase(),
      );
      return iconText === 'tune' || iconText === 'settings';
    }) ?? null
  );
}

/** The agent toggle shows its state only in its icon: `spark_on` or `spark_off`. */
function iconName(btn: Element): string {
  const icon = btn.querySelector('mat-icon');
  return (icon?.getAttribute('fonticon') ?? icon?.textContent ?? '').trim().toLowerCase();
}

export function findFlowAgentToggle(): HTMLButtonElement | null {
  for (const btn of queryAll<HTMLButtonElement>(document, 'button')) {
    if (!isRendered(btn)) continue;
    const label = buttonLabelText(btn);
    if (/flow\s*(?:智能体|agent)/i.test(label)) return btn;
    const icon = iconName(btn);
    if (icon === 'spark_off' || icon === 'spark_on') return btn;
  }
  return null;
}

/** The agent side panel's close button, while that panel holds the only composer. */
export function findFlowAgentPanelClose(): HTMLButtonElement | null {
  return (
    queryAll<HTMLButtonElement>(
      document,
      'flow-agent-panel button[aria-label="Close"], flow-agent-panel button[aria-label="关闭"]',
    ).find(isRendered) ?? null
  );
}

export function isFlowAgentActive(btn: HTMLElement | null): boolean {
  if (!btn) return false;
  if (btn.getAttribute('aria-pressed') === 'true' || btn.getAttribute('aria-checked') === 'true') {
    return true;
  }
  const icon = iconName(btn);
  if (icon === 'spark_on') return true;
  if (icon === 'spark_off') return false;
  return btn.classList.contains('active') || btn.classList.contains('is-active');
}

export function findFlowToolsTrigger(): HTMLElement | null {
  for (const el of queryAll<HTMLElement>(document, 'a[href*="/tools"], button')) {
    if (!isRendered(el)) continue;
    const label = buttonLabelText(el);
    if (
      /^(?:tools|工具|flow\s*tools)$/i.test(label) ||
      el.getAttribute('href')?.includes('/tools')
    ) {
      return el;
    }
  }
  return null;
}

export function findFlowGenerateButton(field: HTMLElement): HTMLElement | null {
  const root = flowComposerRootOf(field);
  for (const selector of [
    'button[aria-label*="开始生成"]',
    'button[aria-label*="生成"]',
    'button[aria-label*="Generate" i]',
    'button[aria-label*="Send" i]',
    'button[type="submit"]',
  ]) {
    for (const btn of queryAll<HTMLElement>(root, selector)) {
      if (isRendered(btn) && !isFlowStopButton(btn)) return btn;
    }
  }
  for (const btn of queryAll<HTMLButtonElement>(root, 'button')) {
    if (!isRendered(btn) || isFlowStopButton(btn)) continue;
    const label = buttonLabelText(btn);
    if (/开始生成|generate|send/i.test(label)) return btn;
    const icon = btn.querySelector('mat-icon');
    const iconName = (icon?.getAttribute('fonticon') ?? icon?.textContent ?? '')
      .trim()
      .toLowerCase();
    if (iconName === 'arrow_forward' || iconName === 'send') return btn;
  }
  const docFallback = queryAll<HTMLElement>(
    document,
    'button[aria-label="开始生成"], button[aria-label*="开始生成"], button[aria-label="Generate"], button[aria-label*="Generate" i]',
  ).find((btn) => isVisuallyVisible(btn) && !isFlowStopButton(btn) && !isVoyagerUiElement(btn));
  if (docFallback) return docFallback;

  for (const btn of queryAll<HTMLButtonElement>(document, 'button')) {
    if (!isVisuallyVisible(btn) || isFlowStopButton(btn) || isVoyagerUiElement(btn)) continue;
    const icon = btn.querySelector('mat-icon');
    const iconName = (icon?.getAttribute('fonticon') ?? icon?.textContent ?? '')
      .trim()
      .toLowerCase();
    if (iconName === 'arrow_forward') return btn;
  }
  return null;
}

export function isFlowStopButton(el: Element): boolean {
  const label = buttonLabelText(el);
  if (/\bstop\b|停止|取消生成/i.test(label)) return true;
  const icon = el.querySelector('mat-icon');
  const iconName = (icon?.getAttribute('fonticon') ?? icon?.textContent ?? '').trim().toLowerCase();
  return iconName === 'stop' || iconName === 'stop_circle';
}

export function readFlowAttachmentChips(root: HTMLElement): HTMLElement[] {
  return queryAll<HTMLElement>(
    root,
    [
      '[data-test-id*="ingredient"]',
      '[data-test-id*="frame"]',
      '[data-test-id*="attachment"]',
      '.attachment-chip',
      '.ingredient-chip',
      '.frame-chip',
      'mat-chip-row',
    ].join(', '),
  ).filter(isRendered);
}

export function hasFlowUploadBusy(root: HTMLElement): boolean {
  return queryAll<HTMLElement>(
    root,
    '[role="progressbar"], mat-progress-spinner, mat-progress-bar, [data-uploading="true"], .uploading',
  ).some(isRendered);
}

function isUiIconImage(img: HTMLImageElement): boolean {
  if (img.closest('mat-icon, .avatar, button[aria-label*="account" i]')) return true;
  const src = img.getAttribute('src') ?? '';
  if (/avatar|profile|favicon/i.test(src)) return true;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  return w > 0 && h > 0 && w <= 48 && h <= 48;
}

export function flowAssetContainer(): ParentNode {
  return (
    queryAll<HTMLElement>(
      document,
      'flow-asset-grid, .asset-grid, [data-test-id*="asset-grid"], main',
    ).find(isRendered) ?? document.body
  );
}

export interface FlowMediaEntry {
  readonly kind: 'video' | 'image';
  readonly element: HTMLElement;
  readonly src: string;
  readonly label: string;
  readonly card: HTMLElement;
}

export function readFlowGeneratedMedia(): FlowMediaEntry[] {
  const container = flowAssetContainer();
  const composer = findFlowComposerField();
  const composerRoot = composer ? flowComposerRootOf(composer) : null;
  const entries: FlowMediaEntry[] = [];
  const seen = new Set<HTMLElement>();

  for (const video of queryAll<HTMLVideoElement>(container, 'video')) {
    if (!isRendered(video) || composerRoot?.contains(video)) continue;
    const src =
      video.getAttribute('data-hd-src')?.trim() ||
      video.currentSrc?.trim() ||
      video.getAttribute('src')?.trim() ||
      video.querySelector('source')?.getAttribute('src')?.trim() ||
      '';
    if (!src) continue;
    seen.add(video);
    const card =
      video.closest<HTMLElement>(
        'flow-asset-card, .asset-card, .generation-card, [data-test-id*="asset"], article',
      ) ?? video;
    entries.push({
      kind: 'video',
      element: video,
      src,
      label:
        normalizeForCompare(video.getAttribute('aria-label') ?? '') ||
        `Flow video ${entries.length + 1}`,
      card,
    });
  }

  for (const img of queryAll<HTMLImageElement>(container, 'img')) {
    if (!isRendered(img) || composerRoot?.contains(img) || isUiIconImage(img)) continue;
    const src =
      img.closest('[data-full-size-url]')?.getAttribute('data-full-size-url')?.trim() ||
      img.closest('[data-full-size-image-uri]')?.getAttribute('data-full-size-image-uri')?.trim() ||
      img.getAttribute('src')?.trim() ||
      '';
    if (!src) continue;
    seen.add(img);
    const card =
      img.closest<HTMLElement>(
        'flow-asset-card, .asset-card, .generation-card, [data-test-id*="asset"], article',
      ) ?? img;
    entries.push({
      kind: 'image',
      element: img,
      src,
      label:
        normalizeForCompare(img.getAttribute('alt') ?? '') || `Flow image ${entries.length + 1}`,
      card,
    });
  }
  return entries;
}

/**
 * The grid lists newest first, so a batch keyed by counts (`before` assets
 * existed when it was sent, `after` once it finished) sits at the front.
 */
export function flowBatch<T>(all: readonly T[], before: number, after?: number): T[] {
  const from = after === undefined ? 0 : Math.max(0, all.length - after);
  return all.slice(from, Math.max(from, all.length - before));
}

export function hasFlowGeneratingBusy(): boolean {
  const container = flowAssetContainer();
  if (
    queryAll<HTMLElement>(
      container,
      [
        '[role="progressbar"]',
        'mat-progress-spinner',
        'mat-progress-bar',
        '[aria-busy="true"]',
        '.generating',
        '.loading-percentage',
        '[data-status="generating"]',
        '[data-status="queued"]',
      ].join(', '),
    ).some(isVisuallyVisible)
  ) {
    return true;
  }
  return queryAll<HTMLElement>(document, 'button').some(
    (btn) => isVisuallyVisible(btn) && isFlowStopButton(btn),
  );
}

export function readFlowAccountEvidence(): Record<string, unknown> {
  const evidence: Record<string, unknown> = {};
  for (const el of queryAll<HTMLElement>(
    document,
    'header *, [data-test-id*="credit"], .credits, .plan-badge',
  )) {
    if (!isRendered(el)) continue;
    const text = normalizeForCompare(el.textContent ?? '');
    if (!text || text.length > 60) continue;
    if (/\b(?:ultra|pro)\b/i.test(text) && !evidence.plan) evidence.plan = text;
    if (/\d[\d,]*\s*(?:credits?|积分)/i.test(text) && !evidence.credits) evidence.credits = text;
  }
  return evidence;
}

export { isButtonClickable };

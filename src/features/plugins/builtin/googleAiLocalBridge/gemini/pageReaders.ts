/**
 * Read-only DOM and route helpers for Gemini Web (`gemini.google.com`).
 * Builds on `src/core/gemini/*` primitives with live-verified selectors.
 */
import { findGeminiChatInput } from '@/core/gemini/composer/inputs';
import { findGeminiSendButton } from '@/core/gemini/composer/send';
import { getBundledGeminiSelectorView, getGeminiSelectorView } from '@/core/gemini/selectors';
import {
  GEMINI_EXCHANGE_OWNER,
  GEMINI_TURN_HOSTS,
  GEMINI_USER_TURN_HOSTS,
} from '@/core/gemini/turnOwners';
import { getGeminiTurnSelectors } from '@/core/gemini/turnSelectors';
import { readComposer } from '@/core/services/composer';
import { isEditable } from '@/core/services/composer/find';
import type { ChatMode } from '@/features/bridge/protocol';
import { generatedImageOwner } from '@/pages/content/watermarkRemover/generatedImageOwner';

import {
  isEnabledButton,
  isRendered,
  isVisuallyVisible,
  isVoyagerUiElement,
  normalizeForCompare,
  queryAll,
} from '../shared/domUtils';

const CONVERSATION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const APP_IGNORED_SEGMENTS = new Set(['download', 'new']);

/** Synthetic conversation id returned when Temporary Chat stays on `/app` or `/temp`. */
export const GEMINI_TEMP_CONVERSATION_ID = 'gemini-temp';

/** Whether the active Gemini route matches `expectedId`, including Temporary Chat (`gemini-temp`). */
export function geminiConversationMatches(
  expectedId: string,
  pathname: string = location.pathname,
): boolean {
  const actual = readGeminiConversationId(pathname);
  if (expectedId === GEMINI_TEMP_CONVERSATION_ID) {
    return (
      (actual === null && /(?:^|\/)(?:app|temp)(?:\/|$)/.test(pathname)) ||
      (actual !== null && /(?:^|\/)app\/[^/?#]+/.test(pathname))
    );
  }
  return actual === expectedId;
}

function getComposerOuterRootSelector(): string {
  const view = getGeminiSelectorView();
  return [...view.profiles['vim.host'], '.input-area-container', 'project-chat-window'].join(', ');
}

function getComposerRootSelector(): string {
  const view = getGeminiSelectorView();
  return [getComposerOuterRootSelector(), ...view.profiles['inputCollapse.wrapper']].join(', ');
}

function getDeepResearchPanelSelector(): string {
  return getGeminiSelectorView().profiles['exportLayout.inactiveCanvas'].join(', ');
}

function hasClassAncestor(el: Element, className: string): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (cur.classList.contains(className)) return true;
    cur = cur.parentElement;
  }
  return false;
}

export function findDeepResearchPanel(): HTMLElement | null {
  return (
    queryAll<HTMLElement>(document, getDeepResearchPanelSelector()).find(
      (el) =>
        isRendered(el) && !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
    ) ?? null
  );
}

const SEND_BUTTON_FALLBACK_SELECTORS = [
  '.send-button.submit button',
  'button.send-button',
  'button[aria-label*="发送"]',
  'button[aria-label*="Send" i]',
] as const;

const LOGIN_CONTROL_SELECTOR = [
  'a[href*="accounts.google.com"]',
  'a[aria-label*="登录"]',
  'a[aria-label*="Sign in" i]',
  'button[aria-label*="登录"]',
  'button[aria-label*="Sign in" i]',
].join(', ');

/** Extract the conversation or notebook id from a Gemini URL pathname. */
export function readGeminiConversationId(pathname: string = location.pathname): string | null {
  const appMatch = /\/app\/([^/?#]+)/.exec(pathname)?.[1];
  if (appMatch && !APP_IGNORED_SEGMENTS.has(appMatch) && CONVERSATION_ID_RE.test(appMatch)) {
    return appMatch;
  }
  const gemMatch = /\/gem\/[^/]+\/([^/?#]+)/.exec(pathname)?.[1];
  if (gemMatch && CONVERSATION_ID_RE.test(gemMatch)) return gemMatch;
  const notebookMatch = /\/notebook\/([^/?#]+)/.exec(pathname)?.[1];
  if (notebookMatch && CONVERSATION_ID_RE.test(notebookMatch)) return notebookMatch;
  return null;
}

export function findGeminiComposerField(): HTMLElement | null {
  const coreMatch = findGeminiChatInput();
  if (coreMatch && isRendered(coreMatch)) return coreMatch;
  const view = getGeminiSelectorView();
  const selectors = ['.ql-editor[role="textbox"]', ...view.profiles['composer.candidates']];
  for (const selector of selectors) {
    for (const el of queryAll<HTMLElement>(document, selector)) {
      if (isEditable(el) && isRendered(el)) return el;
    }
  }
  return null;
}

export function geminiComposerRootOf(field: HTMLElement): HTMLElement {
  const wrapper = getGeminiSelectorView().profiles['inputCollapse.wrapper'].join(', ');
  return (
    field.closest<HTMLElement>(getComposerOuterRootSelector()) ??
    (wrapper ? field.closest<HTMLElement>(wrapper) : null) ??
    field.parentElement ??
    field
  );
}

export function isGeminiComposerElement(target: Element): boolean {
  if (target.closest(getComposerRootSelector())) return true;
  return target.matches('.ql-editor, [contenteditable="true"], textarea');
}

export function hasGeminiLoginControl(): boolean {
  return queryAll<HTMLElement>(document, LOGIN_CONTROL_SELECTOR).some(isRendered);
}

export function findGeminiSendControl(field: HTMLElement): HTMLElement | null {
  const coreBtn = findGeminiSendButton(field);
  if (coreBtn && isRendered(coreBtn)) return coreBtn;
  const root = geminiComposerRootOf(field);
  for (const selector of SEND_BUTTON_FALLBACK_SELECTORS) {
    for (const el of queryAll<HTMLElement>(root, selector)) {
      const btn = el.closest('button') ?? el;
      if (isRendered(btn) && !isGeminiStopButton(btn)) return btn;
    }
  }
  for (const btn of queryAll<HTMLButtonElement>(root, 'button')) {
    if (!isRendered(btn) || isGeminiStopButton(btn)) continue;
    const icon = btn.querySelector('mat-icon');
    const iconName = (icon?.getAttribute('fonticon') ?? icon?.textContent ?? '')
      .trim()
      .toLowerCase();
    if (iconName === 'send') return btn;
  }
  return (
    queryAll<HTMLElement>(
      document,
      'button[aria-label="发送"], button[aria-label="Send message"], button.send-button',
    ).find(
      (btn) => isVisuallyVisible(btn) && !isGeminiStopButton(btn) && !isVoyagerUiElement(btn),
    ) ?? null
  );
}

export function isGeminiStopButton(el: Element): boolean {
  const label = [
    el.getAttribute('aria-label'),
    el.getAttribute('mattooltip'),
    el.getAttribute('title'),
    el.textContent,
  ]
    .filter(Boolean)
    .join(' ');
  if (/\bstop\b|停止/i.test(label)) return true;
  const icon = el.querySelector('mat-icon');
  const iconName = (icon?.getAttribute('fonticon') ?? icon?.textContent ?? '').trim().toLowerCase();
  return iconName === 'stop' || iconName === 'stop_circle';
}

export function hasGeminiStopControl(): boolean {
  const field = findGeminiComposerField();
  const root = field ? geminiComposerRootOf(field) : document;
  const buttons = queryAll<HTMLElement>(root, 'button, .send-button.stop');
  if (buttons.some((btn) => isVisuallyVisible(btn) && isGeminiStopButton(btn))) return true;
  return queryAll<HTMLElement>(document, '.send-button.stop button').some(isVisuallyVisible);
}

export interface GeminiModeButtons {
  readonly chat: HTMLButtonElement | null;
  readonly task: HTMLButtonElement | null;
}

export function findGeminiModeButtons(): GeminiModeButtons {
  let chat: HTMLButtonElement | null = null;
  let task: HTMLButtonElement | null = null;
  for (const btn of queryAll<HTMLButtonElement>(document, 'button.gem-segmented-button-action')) {
    if (!isRendered(btn)) continue;
    const text = normalizeForCompare(btn.textContent ?? '').toLowerCase();
    if (text === '对话' || text === 'chat') chat = btn;
    else if (text === '任务' || text === 'task') task = btn;
  }
  return { chat, task };
}

export function readGeminiMode(): ChatMode {
  const { chat, task } = findGeminiModeButtons();
  if (!chat && !task) return 'chat';
  if (chat?.getAttribute('aria-pressed') === 'true') return 'chat';
  if (task?.getAttribute('aria-pressed') === 'true') return 'task';
  return 'unknown';
}

export function readComposerDraft(field: HTMLElement): string {
  return normalizeForCompare(readComposer(field));
}

function dedupeTopLevel(elements: readonly HTMLElement[]): HTMLElement[] {
  return elements.filter((el, i) => !elements.some((other, j) => j !== i && other.contains(el)));
}

export function readGeminiUserTurns(): HTMLElement[] {
  const selectors = getGeminiTurnSelectors('turn.userWithHosts');
  const inactive = getDeepResearchPanelSelector();
  const raw = queryAll<HTMLElement>(
    document.body,
    [GEMINI_USER_TURN_HOSTS, ...selectors].join(', '),
  ).filter((el) => isRendered(el) && !el.closest(inactive));
  const hosts = raw.filter((el) => el.matches(GEMINI_USER_TURN_HOSTS));
  return dedupeTopLevel(hosts.length > 0 ? hosts : raw);
}

export function readGeminiAssistantTurns(): HTMLElement[] {
  const selectors = getGeminiTurnSelectors('turn.assistantWithHosts');
  const excluded = [
    getDeepResearchPanelSelector(),
    'model-thoughts',
    '[data-test-id*="thought"]',
  ].join(', ');
  const raw = queryAll<HTMLElement>(document.body, selectors.join(', ')).filter(
    (el) =>
      isRendered(el) &&
      !el.closest(excluded) &&
      !hasClassAncestor(el, 'thoughts-container') &&
      !hasClassAncestor(el, 'thoughts-content'),
  );
  const hosts = raw.filter((el) => el.matches(GEMINI_TURN_HOSTS));
  return dedupeTopLevel(hosts.length > 0 ? hosts : raw);
}

function explicitTurnId(el: Element): string | null {
  for (const attr of ['data-turn-key', 'data-message-id', 'data-response-id', 'id']) {
    const val = el.getAttribute(attr)?.trim();
    if (val) return val;
  }
  return null;
}

export function readUserTurnKey(el: Element, index: number): string {
  const own = explicitTurnId(el);
  if (own) return own;
  const ownerId = el.closest(GEMINI_EXCHANGE_OWNER)?.id?.trim();
  return ownerId ? `${ownerId}:user` : `gemini-user-${index}`;
}

export function readAssistantTurnKey(el: Element, index: number): string {
  const own = explicitTurnId(el);
  if (own) return own;
  const ownerId = el.closest(GEMINI_EXCHANGE_OWNER)?.id?.trim();
  return ownerId ? `${ownerId}:assistant` : `gemini-assistant-${index}`;
}

function followsInDom(a: Node, b: Node): boolean {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

/** Find the assistant turn paired with `afterUserTurnKey`, or null if not yet mounted. */
export function findAssistantTurnAfterUserKey(afterUserTurnKey: string): {
  readonly user: HTMLElement;
  readonly assistant: HTMLElement | null;
  readonly assistantIndex: number;
} | null {
  const users = readGeminiUserTurns();
  let userIndex = users.findIndex((u, i) => readUserTurnKey(u, i) === afterUserTurnKey);
  if (userIndex < 0) {
    const synthetic = /^gemini-user-(\d+)$/.exec(afterUserTurnKey);
    if (synthetic) {
      const idx = Number(synthetic[1]);
      if (idx >= 0 && idx < users.length) userIndex = idx;
    }
  }
  if (userIndex < 0) return null;
  const user = users[userIndex];
  const nextUser = users[userIndex + 1] ?? null;
  const assistants = readGeminiAssistantTurns();
  const owner = user.closest(GEMINI_EXCHANGE_OWNER);
  if (owner) {
    const idx = assistants.findIndex((a) => owner.contains(a));
    if (idx >= 0) return { user, assistant: assistants[idx], assistantIndex: idx };
  }
  const idx = assistants.findIndex(
    (a) => followsInDom(user, a) && (!nextUser || followsInDom(a, nextUser)),
  );
  return { user, assistant: idx >= 0 ? assistants[idx] : null, assistantIndex: idx };
}

export function findAssistantTurnByKey(
  key: string,
): { readonly element: HTMLElement; readonly turnKey: string } | null {
  const assistants = readGeminiAssistantTurns();
  for (let i = 0; i < assistants.length; i += 1) {
    const turnKey = readAssistantTurnKey(assistants[i], i);
    if (turnKey === key) return { element: assistants[i], turnKey };
  }
  // Also allow looking up by user turn key as fallback.
  const after = findAssistantTurnAfterUserKey(key);
  if (after?.assistant) {
    return {
      element: after.assistant,
      turnKey: readAssistantTurnKey(after.assistant, after.assistantIndex),
    };
  }
  return null;
}

export function readGeminiAttachmentChips(root: HTMLElement): HTMLElement[] {
  return queryAll<HTMLElement>(
    root,
    [
      '.file-preview-container',
      'uploader-file-preview',
      'xap-file-uploader .file-chip',
      '[data-test-id*="file-preview"]',
      '[data-test-id*="attachment"]',
      'mat-chip-row',
      '.input-area-attachments > *',
    ].join(', '),
  ).filter(isRendered);
}

export function hasGeminiUploadBusy(root: HTMLElement): boolean {
  return queryAll<HTMLElement>(
    root,
    '[role="progressbar"], mat-progress-spinner, mat-progress-bar, .uploading, [data-uploading="true"]',
  ).some(isRendered);
}

export function isButtonClickable(btn: HTMLElement | null): btn is HTMLElement {
  return Boolean(btn && isRendered(btn) && isEnabledButton(btn));
}

const SIDEBAR_OPEN_SELECTOR = [
  'button[aria-label="打开边栏"]',
  'button[aria-label*="Open menu" i]',
  'button[aria-label*="Expand" i]',
].join(', ');

export function findGeminiSidebarOpenToggle(): HTMLButtonElement | null {
  return (
    queryAll<HTMLButtonElement>(document, SIDEBAR_OPEN_SELECTOR).find(
      (btn) => isVisuallyVisible(btn) && btn.getAttribute('aria-expanded') !== 'true',
    ) ?? null
  );
}

export interface GeminiOverlayMenuReader {
  (itemSelector: string, trigger: HTMLElement | null): HTMLElement[];
  captureSubmenu(trigger: HTMLElement): void;
}

interface MenuScope {
  readonly previous: ReadonlySet<HTMLElement>;
  claimed: HTMLElement | null;
}

/** Distance between two rectangles, including their overlap. */
function menuAnchorDistance(trigger: HTMLElement, menu: HTMLElement): number {
  const anchor = trigger.getBoundingClientRect();
  const rect = menu.getBoundingClientRect();
  const dx = Math.max(anchor.left - rect.right, rect.left - anchor.right, 0);
  const dy = Math.max(anchor.top - rect.bottom, rect.top - anchor.bottom, 0);
  return dx * dx + dy * dy;
}

/** Resolve explicit ownership first, then a single newly visible native menu. */
export function createGeminiOverlayMenuReader(): GeminiOverlayMenuReader {
  const bundle = getBundledGeminiSelectorView();
  const containerSelector = [
    ...bundle.profiles['modelPicker.container'],
    'gem-popover-menu',
    ...bundle.profiles['canvasEntry.menus'],
    '[role="menu"]',
  ].join(', ');
  const anyItemSelector = [
    ...bundle.profiles['modelPicker.thinkingItems'],
    '[role="menuitemradio"]',
    '[role="menuitemcheckbox"]',
  ].join(', ');
  const visible = (element: HTMLElement) =>
    isVisuallyVisible(element) && !isVoyagerUiElement(element);
  const nativeMenus = () => queryAll<HTMLElement>(document, containerSelector).filter(visible);
  const capture = (): MenuScope => ({ previous: new Set(nativeMenus()), claimed: null });
  const main = capture();
  const submenus = new Map<HTMLElement, MenuScope>();

  const resolve = (trigger: HTMLElement, scope: MenuScope): HTMLElement | null => {
    if (!trigger.isConnected || !visible(trigger)) return null;
    const controlledId = trigger.getAttribute('aria-controls');
    if (controlledId) {
      const controlled = document.getElementById(controlledId);
      return controlled && visible(controlled) && trigger.getAttribute('aria-expanded') !== 'false'
        ? controlled
        : null;
    }
    if (scope.claimed && visible(scope.claimed)) return scope.claimed;
    const fresh = nativeMenus().filter((menu) => !scope.previous.has(menu));
    // Ignore broad overlay wrappers unless they directly own menu items.
    const owners = fresh.filter((menu) =>
      queryAll<HTMLElement>(menu, anyItemSelector).some(
        (item) => visible(item) && item.closest(containerSelector) === menu,
      ),
    );
    const roots = owners.filter(
      (menu) => !owners.some((other) => other !== menu && other.contains(menu)),
    );
    const linked = roots.filter(
      (menu) =>
        trigger.contains(menu) ||
        (!!trigger.id &&
          fresh.some(
            (candidate) =>
              candidate.contains(menu) &&
              candidate.getAttribute('aria-labelledby')?.split(/\s+/).includes(trigger.id),
          )),
    );
    const candidates = linked.length
      ? linked
      : roots.filter(
          (menu) =>
            // A menu explicitly labelled by another trigger cannot belong to this one.
            !fresh.some(
              (candidate) => candidate.contains(menu) && candidate.hasAttribute('aria-labelledby'),
            ),
        );
    const ranked = candidates
      .map((menu) => ({ menu, distance: menuAnchorDistance(trigger, menu) }))
      .sort((a, b) => a.distance - b.distance);
    // If layout and ownership do not distinguish the candidates, fail closed.
    if (!ranked.length || ranked[0].distance === ranked[1]?.distance) return null;
    scope.claimed = ranked[0].menu;
    return scope.claimed;
  };

  const read = ((itemSelector: string, trigger: HTMLElement | null) => {
    if (!trigger) return [];
    const root = resolve(trigger, main);
    if (!root) return [];
    const containers = [root];
    for (const [submenuTrigger, scope] of submenus) {
      if (!root.contains(submenuTrigger)) continue;
      const submenu = resolve(submenuTrigger, scope);
      if (submenu) containers.push(submenu);
    }
    const results = new Set<HTMLElement>();
    for (const container of containers) {
      for (const item of queryAll<HTMLElement>(container, itemSelector)) {
        if (visible(item)) results.add(item);
      }
    }
    return [...results];
  }) as GeminiOverlayMenuReader;
  read.captureSubmenu = (trigger) => submenus.set(trigger, capture());
  return read;
}

export function queryGeminiMediaImages(root: HTMLElement): HTMLImageElement[] {
  return queryAll<HTMLImageElement>(root, 'img').filter(
    (img) =>
      isRendered(img) &&
      (Boolean(generatedImageOwner(img)) ||
        Boolean(img.closest('single-image, .generated-images, [data-full-size-image-uri]')) ||
        (img.getAttribute('src') ?? '').includes('googleusercontent.com')),
  );
}

export function stripGeminiThoughtsAndActions(clone: HTMLElement): void {
  const view = getGeminiSelectorView();
  const skipSelector = [
    ...view.profiles['responseActions.bars'],
    'model-thoughts',
    '.response-footer',
    '[data-test-id*="thought"]',
  ].join(', ');
  for (const skip of clone.querySelectorAll(skipSelector)) {
    skip.remove();
  }
  for (const el of clone.querySelectorAll('*')) {
    if (el.classList.contains('thoughts-container') || el.classList.contains('thoughts-content')) {
      el.remove();
    }
  }
}

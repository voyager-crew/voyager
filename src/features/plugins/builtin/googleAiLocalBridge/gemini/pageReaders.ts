/**
 * Read-only DOM and route helpers for Gemini Web (`gemini.google.com`).
 * Builds on `src/core/gemini/*` primitives with live-verified selectors.
 */
import {
  controlledMenuTarget,
  createMenuConflictCheck,
  menuLabelIds,
} from '@/core/conversation/menu';
import type { ConversationMessage } from '@/core/conversation/reader';
import { readGeminiConversationId } from '@/core/gemini/conversationIdentity';
import {
  createGeminiConversationReader,
  readGeminiMessageKey,
} from '@/core/gemini/conversationReader';
import { getBundledGeminiSelectorView, getGeminiSelectorView } from '@/core/gemini/selectors';
import { readComposer } from '@/core/services/composer';
import { filterTopLevel } from '@/core/utils/array';
import type { ChatMode } from '@/features/bridge/protocol';

import {
  isEnabledButton,
  isRendered,
  isVisuallyVisible,
  isVoyagerUiElement,
  normalizeForCompare,
  queryAll,
} from '../shared/domUtils';
import { findGeminiSentUser, isGeminiSentPrompt, readGeminiAuthoredText } from './sentPrompt';

export { readGeminiConversationId };
export {
  geminiComposerRootOf,
  isGeminiComposerElement,
  isGeminiStopButton,
  hasGeminiStopControl,
} from '@/core/gemini/composer/controls';
export { queryGeminiMediaImages } from '@/core/gemini/content/message';

/** Synthetic conversation id returned when Temporary Chat stays on `/app` or `/temp`. */
export const GEMINI_TEMP_CONVERSATION_ID = 'gemini-temp';

export function findGeminiTempChatButton(): HTMLButtonElement | null {
  for (const btn of queryAll<HTMLButtonElement>(document, 'temp-chat-button button')) {
    if (isVisuallyVisible(btn)) return btn;
  }
  for (const btn of queryAll<HTMLButtonElement>(document, 'button')) {
    if (!isVisuallyVisible(btn)) continue;
    const label = btn.getAttribute('aria-label') ?? '';
    if (/临时对话|temporary\s*chat/i.test(label)) return btn;
  }
  return null;
}

// Live Chrome 159: on, the chat window gets `.is-temporary-chat` and the button's label
// says "Turn off temporary chat" (off: "Turn on temporary chat").
const TEMP_CHAT_WINDOW = 'chat-window.is-temporary-chat';
const TEMP_CHAT_OFF_LABEL = /turn off temporary chat|关闭临时对话/i;
const TEMP_CHAT_ON_LABEL = /turn on temporary chat|开启临时对话/i;

/** Positive Temporary Chat evidence: route, chat window, or the button's pressed state. */
export function isGeminiTempChatActive(
  btn: HTMLButtonElement | null = findGeminiTempChatButton(),
): boolean {
  if (location.pathname.includes('/temp')) return true;
  if (queryAll<HTMLElement>(document, TEMP_CHAT_WINDOW).some(isRendered)) return true;
  if (!btn) return false;
  return (
    btn.getAttribute('aria-pressed') === 'true' ||
    TEMP_CHAT_OFF_LABEL.test(btn.getAttribute('aria-label') ?? '') ||
    btn.classList.contains('active') ||
    btn.classList.contains('is-active')
  );
}

// Document-scoped: set by conversation.ready when the caller asked for Temporary Chat.
let tempChatRequested = false;

export function noteGeminiTempChatRequested(requested: boolean): void {
  tempChatRequested = requested;
}

/** The page offers to turn Temporary Chat on, so it is off. */
export function isGeminiTempChatOffered(): boolean {
  const btn = findGeminiTempChatButton();
  return (
    !!btn &&
    TEMP_CHAT_ON_LABEL.test(btn.getAttribute('aria-label') ?? '') &&
    !isGeminiTempChatActive(btn)
  );
}

/** conversation.ready confirmed Temporary Chat for this page, whatever the page shows now. */
export function wasGeminiTempChatRequested(): boolean {
  return tempChatRequested;
}

/** The caller asked for Temporary Chat, unless the page now offers to turn it on. */
export function isGeminiTempChatRequested(): boolean {
  return tempChatRequested && !isGeminiTempChatOffered();
}

/** Whether the active Gemini route matches `expectedId`, including Temporary Chat (`gemini-temp`). */
export function geminiConversationMatches(
  expectedId: string,
  pathname: string = location.pathname,
): boolean {
  const actual = readGeminiConversationId(pathname);
  if (expectedId === GEMINI_TEMP_CONVERSATION_ID) {
    return (
      // A Gem chat (`/gem/<gemId>`) gets `/gem/<gemId>/<id>` like `/app` gets `/app/<id>`.
      (actual === null && /(?:^|\/)(?:app|temp|gem\/[^/?#]+)(?:\/|$)/.test(pathname)) ||
      (actual !== null && /(?:^|\/)(?:app|gem\/[^/?#]+)\/[^/?#]+/.test(pathname))
    );
  }
  return actual === expectedId;
}

function getDeepResearchPanelSelector(): string {
  return getGeminiSelectorView().profiles['exportLayout.inactiveCanvas'].join(', ');
}

export function findDeepResearchPanel(): HTMLElement | null {
  return (
    queryAll<HTMLElement>(document, getDeepResearchPanelSelector()).find(
      (el) =>
        isRendered(el) && !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
    ) ?? null
  );
}

const LOGIN_CONTROL_SELECTOR = [
  'a[href*="accounts.google.com"]',
  'a[aria-label*="登录"]',
  'a[aria-label*="Sign in" i]',
  'button[aria-label*="登录"]',
  'button[aria-label*="Sign in" i]',
].join(', ');

export function findGeminiComposerField(): HTMLElement | null {
  return createGeminiConversationReader().composer();
}

/**
 * Gemini's input area mounts a first editor under `.children-not-ready`, then replaces it
 * (Chrome: about 300 ms later). Text or a click sent to that first editor is lost.
 */
export function isGeminiComposerSettling(field: HTMLElement): boolean {
  return field.closest('.children-not-ready') !== null;
}

export function hasGeminiLoginControl(): boolean {
  return queryAll<HTMLElement>(document, LOGIN_CONTROL_SELECTOR).some(isRendered);
}

export function findGeminiSendControl(field: HTMLElement): HTMLElement | null {
  return createGeminiConversationReader().sendButton(field);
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

export function readGeminiUserTurns(): HTMLElement[] {
  return createGeminiConversationReader()
    .messages()
    .filter((turn) => turn.role === 'user')
    .map((turn) => turn.host);
}

export function readGeminiAssistantTurns(): HTMLElement[] {
  return createGeminiConversationReader()
    .messages()
    .filter((turn) => turn.role === 'assistant')
    .map((turn) => turn.host);
}

// Positional aliases belong to the CLI protocol, never to persisted message identity.
export function readUserTurnKey(el: Element, index: number): string {
  return readGeminiMessageKey(el, 'user') ?? 'gemini-user-' + index;
}

export function readAssistantTurnKey(el: Element, index: number): string {
  return readGeminiMessageKey(el, 'assistant') ?? 'gemini-assistant-' + index;
}

function findPrompt(messages: readonly ConversationMessage[], key: string): HTMLElement | null {
  const users = messages.filter((turn) => turn.role === 'user');
  const match = users.find((user, i) => (user.key ?? 'gemini-user-' + i) === key);
  if (match) return match.host;
  // A synthetic key can arrive before the page has attached its native id.
  const synthetic = /^gemini-user-(\d+)$/.exec(key);
  return synthetic ? (users[Number(synthetic[1])]?.host ?? null) : null;
}

/**
 * The prompt sent as `afterUserTurnKey` and its reply. With `sentText`, the prompt must
 * read as that text: after a re-render it is found again by its text, and a key that now
 * names another prompt gives `'other-prompt'`.
 */
type PromptTurn = { user: HTMLElement; assistant: HTMLElement | null; assistantIndex: number };
export function findAssistantTurnAfterUserKey(afterUserTurnKey: string): PromptTurn | null;
export function findAssistantTurnAfterUserKey(
  afterUserTurnKey: string,
  sentText: string | null,
): PromptTurn | 'other-prompt' | null;
export function findAssistantTurnAfterUserKey(
  afterUserTurnKey: string,
  sentText: string | null = null,
): PromptTurn | 'other-prompt' | null {
  const messages = createGeminiConversationReader().messages();
  let user = findPrompt(messages, afterUserTurnKey);
  if (sentText !== null && (!user || !isGeminiSentPrompt(user, sentText))) {
    const again = findGeminiSentUser(messages, sentText);
    if (again) user = again.host;
    else if (user && readGeminiAuthoredText(user)) return 'other-prompt' as const;
    else return null;
  }
  if (!user) return null;
  const assistants = messages.filter((turn) => turn.role === 'assistant');
  const assistantIndex = assistants.findIndex((turn) => turn.prompt === user);
  return { user, assistant: assistants[assistantIndex]?.host ?? null, assistantIndex };
}

type ReplyTurn = { element: HTMLElement; turnKey: string };
export function findGeminiAssistant(
  messages: readonly ConversationMessage[],
  key: string | null,
): ReplyTurn | null;
export function findGeminiAssistant(
  messages: readonly ConversationMessage[],
  key: string | null,
  sentText: string | null,
): ReplyTurn | 'other-prompt' | null;
export function findGeminiAssistant(
  messages: readonly ConversationMessage[],
  key: string | null,
  sentText: string | null = null,
): ReplyTurn | 'other-prompt' | null {
  const assistants = messages.filter((turn) => turn.role === 'assistant');
  if (sentText !== null) {
    // The reply `turns.waitReply` handed back: it must still answer our prompt.
    const byKey = assistants.find((turn, i) => (turn.key ?? 'gemini-assistant-' + i) === key);
    if (byKey?.role === 'assistant' && byKey.prompt && isGeminiSentPrompt(byKey.prompt, sentText)) {
      return { element: byKey.host, turnKey: key as string };
    }
    const again = findGeminiSentUser(messages, sentText);
    const index = again ? assistants.findIndex((turn) => turn.prompt === again.host) : -1;
    const message = assistants[index];
    if (message)
      return { element: message.host, turnKey: message.key ?? 'gemini-assistant-' + index };
    return byKey ? ('other-prompt' as const) : null;
  }
  let index =
    key === null
      ? assistants.length - 1
      : assistants.findIndex((turn, i) => (turn.key ?? 'gemini-assistant-' + i) === key);
  if (index < 0 && key !== null) {
    const prompt = findPrompt(messages, key);
    if (prompt) index = assistants.findIndex((turn) => turn.prompt === prompt);
  }
  const message = assistants[index];
  if (!message) return null;
  return { element: message.host, turnKey: message.key ?? 'gemini-assistant-' + index };
}

export function findAssistantTurnByKey(key: string) {
  return findGeminiAssistant(createGeminiConversationReader().messages(), key);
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
  const overlaySelector = bundle.profiles['modelPicker.overlayPane'].join(', ');
  const anyItemSelector = [
    ...bundle.profiles['modelPicker.thinkingItems'],
    '[role="menuitemradio"]',
    '[role="menuitemcheckbox"]',
  ].join(', ');
  const visible = (element: HTMLElement) =>
    isVisuallyVisible(element) &&
    !isVoyagerUiElement(element) &&
    !element.closest('[inert], [data-gv-plugin], [data-gv-layer]');
  const panelSelector = containerSelector + ', [role="listbox"]';
  const isPanel = (element: HTMLElement) =>
    !element.matches(overlaySelector) || element.matches('[role="menu"], [role="listbox"]');
  const nativeMenus = () => queryAll<HTMLElement>(document, containerSelector).filter(visible);
  const capture = (): MenuScope => ({ previous: new Set(nativeMenus()), claimed: null });
  const main = capture();
  const submenus = new Map<HTMLElement, MenuScope>();

  const resolve = (trigger: HTMLElement, scope: MenuScope): HTMLElement | null => {
    if (!trigger.isConnected || !visible(trigger)) return null;
    const owner = controlledMenuTarget(trigger);
    if (owner === null) return null;
    const conflicts = createMenuConflictCheck(
      trigger,
      `button, [aria-haspopup], [role="button"], ${anyItemSelector}`,
    );
    if (owner) {
      if (trigger.getAttribute('aria-expanded') === 'false') return null;
      // Material panels can wrap a native list, and popovers can wrap gem-menu.
      // A single chain is one popup. Two branches have no unique owner.
      const panels = queryAll<HTMLElement>(owner, panelSelector).filter(
        (panel) => isPanel(panel) && visible(panel),
      );
      if (owner.matches(panelSelector) && isPanel(owner) && visible(owner)) panels.unshift(owner);
      const inner = panels.at(-1);
      if (!inner || !panels.every((panel) => panel.contains(inner)) || conflicts(inner))
        return null;
      return panels[0];
    }
    if (scope.claimed && visible(scope.claimed) && !conflicts(scope.claimed)) return scope.claimed;
    const fresh = nativeMenus().filter((menu) => !scope.previous.has(menu));
    // Ignore broad overlay wrappers unless they directly own menu items.
    const owners = fresh.filter((menu) =>
      queryAll<HTMLElement>(menu, anyItemSelector).some(
        (item) => visible(item) && item.closest(containerSelector) === menu,
      ),
    );
    const roots = filterTopLevel(owners).filter((menu) => !conflicts(menu));
    const linked = roots.filter(
      (menu) =>
        trigger.contains(menu) ||
        (!!trigger.id &&
          fresh.some(
            (candidate) => candidate.contains(menu) && menuLabelIds(candidate).includes(trigger.id),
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

const TURN_METADATA = /BardVeMetadataKey:([A-Za-z0-9+/=_-]+)/;
const TURN_RESPONSE_ID = /^r_[A-Za-z0-9_-]+$/;
const TURN_CONVERSATION_ID = /^c_[A-Za-z0-9_-]{1,128}$/;

/**
 * The saved chat a turn belongs to. Live Gemini: once a chat has its id, the `jslog` of a
 * turn's controls carries `BardVeMetadataKey:<base64 JSON>` whose first entry is
 * `["r_<response>", "c_<conversation>", …]`; before that both are empty.
 */
export function readGeminiTurnConversationId(turn: Element): string | null {
  const scope = turn.closest('.conversation-container') ?? turn;
  for (const el of [turn, scope, ...scope.querySelectorAll('[jslog]')]) {
    const encoded = TURN_METADATA.exec(el.getAttribute('jslog') ?? '')?.[1];
    if (!encoded) continue;
    let decoded: unknown;
    try {
      decoded = JSON.parse(atob(encoded));
    } catch {
      continue;
    }
    // Exactly `[["r_<response>", "c_<conversation>", …], …]`; anything else proves nothing.
    const entry = Array.isArray(decoded) ? (decoded[0] as unknown) : null;
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const [response, conversation] = entry as unknown[];
    if (typeof response !== 'string' || !TURN_RESPONSE_ID.test(response)) continue;
    if (typeof conversation !== 'string' || !TURN_CONVERSATION_ID.test(conversation)) continue;
    return conversation.slice(2);
  }
  return null;
}

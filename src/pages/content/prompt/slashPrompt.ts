/** Owns composer slash completion, template filling and send interception. */
import browser from 'webextension-polyfill';

import { promptStorageService } from '@/core/services/StorageService';
import {
  findClosestSendActionButton,
  isSendKeyboardEvent,
} from '@/core/services/composer/sendButton';
import { isImeKeyEvent } from '@/core/services/composer/sendKeys/sendKeyIntent';
import { StorageKeys } from '@/core/types/common';
import { type PromptItem } from '@/core/types/sync';
import { isUserEvent } from '@/core/utils/userEvent';
import type { PromptScheme } from '@/features/prompt/PromptSiteAdapter';
import { isPromptTemplate } from '@/features/prompt/model/promptTemplate';
import { getTranslationSync } from '@/utils/i18n';

import { followGeminiSendKey } from '../sendBehavior/followSendKey';
import { type TemplateFillHandle } from './PromptTemplateFill';
import { createPromptSendReplay } from './promptPageScope';
import { openScopedTemplateFill } from './scopedTemplateFill';
import {
  type SlashAction,
  renderSlashAction,
  runSlashAction,
  slashActionsFor,
} from './slashActions';
import {
  type PromptQuery,
  TOKEN_CLASS,
  placeCaretAtInputStart,
  readText,
} from './slashComposerText';
import {
  inputFromTarget,
  findPromptInputForSendButton,
  findSlashFormInput,
  isInsideSlashInput,
} from './slashInputTargets';
import {
  afterQueryRendered,
  afterSilentSlash,
  isQueryStale,
  readPromptQuery,
  watchSilentEdits,
} from './slashLexical';
import { ghostSuffix, isPromptItem, matchSlashPrompts } from './slashMatch';
import { createPromptPlacements, syncEditedPromptText } from './slashPlacements';
import { SLASH_PREVIEW_ID, createSlashPreview } from './slashPreview';
import {
  hideGhost,
  placeResultList,
  removeGhost,
  renderPromptRow,
  showGhost,
} from './slashPromptView';
import { completeQuery } from './slashTokenEditing';

const ROOT_ID = 'gv-pm-slash-root';
const LIST_ID = 'gv-pm-slash-list';

export interface SlashPromptController {
  destroy: () => void;
}

interface SlashPromptOptions {
  /** The page's light/dark, from the site adapter; every slash surface paints in it. */
  scheme: () => PromptScheme;
  initialItems?: PromptItem[];
  initialCtrlEnterSend?: boolean;
}

export function startPromptSlashCommand(options: SlashPromptOptions): SlashPromptController {
  if (!document.body || document.getElementById(ROOT_ID)) return { destroy: () => {} };

  let items = Array.isArray(options.initialItems) ? options.initialItems.filter(isPromptItem) : [];
  let activeInput: HTMLElement | null = null;
  let activeQuery: PromptQuery | null = null;
  let selectedIndex = 0;
  let results: PromptItem[] = [];
  /** "Manage prompts…" and "Voyager panel…", listed after `results`. */
  let actions: SlashAction[] = [];
  const count = () => results.length + actions.length;
  let ctrlEnterSendEnabled = options.initialCtrlEnterSend === true;
  const effectiveSendKey = followGeminiSendKey((key) => {
    ctrlEnterSendEnabled = key === 'ctrlEnter';
  });
  const { scheme } = options;
  const slashRefreshSuppressedInputs = new WeakSet<HTMLElement>();

  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.className = 'gv-pm-slash-root';
  root.dataset.gvInteraction = 'keyboard';
  root.hidden = true;
  const list = document.createElement('div');
  list.id = LIST_ID;
  list.className = 'gv-pm-slash-list';
  list.setAttribute('role', 'listbox');
  root.appendChild(list);
  document.body.appendChild(root);

  const preview = createSlashPreview({
    resultList: root,
    onValuesEdited: syncEditedPromptText,
    scheme,
  });
  const placements = createPromptPlacements({
    bindPreview: preview.bind,
    scheme,
  });

  /* Outlives `close()` on purpose: accepting a template closes the result list
   * and then opens this, so tearing it down here would dismiss it instantly.
   * Page/account changes and `destroy` close it. */
  let templateFill: TemplateFillHandle | null = null;
  const sendReplay = createPromptSendReplay();

  let stopWatching: (() => void) | null = null;
  /** Rows redrawn under a still pointer report it entering, which is no choice of the reader's. */
  let pointerAtRest = false;
  list.addEventListener('pointermove', () => (pointerAtRest = false));

  function close(): void {
    root.hidden = true;
    stopWatching?.();
    stopWatching = null;
    activeInput = null;
    activeQuery = null;
    results = [];
    preview.hide();
    hideGhost();
  }

  function expandTokensForSend(input: HTMLElement): void {
    close();
    slashRefreshSuppressedInputs.add(input);
    try {
      placements.expandForSend(input);
    } finally {
      slashRefreshSuppressedInputs.delete(input);
    }
  }

  function position(): void {
    const open = Boolean(activeInput && activeQuery && !root.hidden);
    if (!open && !placements.hasMarkers()) return;
    if (open) {
      root.dataset.gvTheme = scheme();
      placeResultList(root, list, activeQuery!, activeInput!);
    }
    placements.position();
  }

  /*
   * A template collects its values before the token is placed, so the token and
   * everything after it see one prompt with one resolved text. "Keep as is"
   * stores the body with its placeholders as they are.
   */
  function openTemplateFillForQuery(
    query: PromptQuery,
    prompt: PromptItem,
    hideInputValue: boolean,
  ): void {
    templateFill?.close();
    templateFill = openScopedTemplateFill({
      text: prompt.text,
      name: prompt.name?.trim() || undefined,
      // Anchored to the composer, not to the result list: the list has just
      // been closed and a hidden element has no rect to position against.
      anchor: query.input,
      theme: scheme(),
      labels: {
        insert: getTranslationSync('pm_fill_insert'),
        keepRaw: getTranslationSync('pm_fill_keep_raw'),
        title: getTranslationSync('pm_fill_title'),
      },
      onSubmit: (filled) => {
        templateFill = null;
        try {
          query.input.focus?.();
        } catch {}
        placements.place(
          query,
          { ...prompt, text: filled, gvSourceText: prompt.text },
          hideInputValue,
        );
      },
      onCancel: () => {
        templateFill = null;
      },
    });
  }

  function confirm(index: number, event: Event): boolean {
    if (syncSilentEdit()) return false;
    const action = actions[index - results.length];
    if (activeQuery && action) {
      // A synthetic Enter/Tab must not turn an untrusted slash query into a panel session.
      if (!isUserEvent(event)) return false;
      const query = activeQuery;
      close();
      runSlashAction(action, query);
      return true;
    }
    if (!activeQuery || !results[index]) return false;
    const prompt = results[index];
    const query = activeQuery;
    const hideInputValue = query.start === 0 && query.end === readText(query.input).length;

    if (isPromptTemplate(prompt.text)) {
      // Grow the query into the name first. A template collects its values
      // before the token is placed, and until then a bare `/` said nothing about
      // what had just been chosen.
      const name = prompt.name!.trim();
      const completed = completeQuery(query, name)
        ? {
            ...query,
            query: name,
            end: query.start + 1 + name.length,
          }
        : query;
      close();
      afterQueryRendered(completed.input, () => {
        if (!root.isConnected) return;
        openTemplateFillForQuery(
          completed,
          prompt,
          completed.start === 0 && completed.end === readText(completed.input).length,
        );
      });
      return true;
    }

    if (!placements.place(query, prompt, hideInputValue)) return false;
    close();
    return true;
  }

  function render(nextResults: PromptItem[]): void {
    results = nextResults;
    actions = slashActionsFor(activeQuery?.query ?? '', results.length > 0);
    selectedIndex = Math.min(selectedIndex, Math.max(0, count() - 1));
    list.replaceChildren();
    if (count() === 0) {
      close();
      return;
    }
    root.hidden = false;
    syncGhost();
    results.forEach((prompt, index) => {
      const row = renderPromptRow(prompt, index === selectedIndex);
      bindHover(row, index, () => preview.show(row, prompt.text));
      row.addEventListener('mousedown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        confirm(index, event);
      });
      list.appendChild(row);
    });
    actions.forEach((action, i) => {
      const index = results.length + i;
      const row = renderSlashAction(action, index === selectedIndex, (event) =>
        confirm(index, event),
      );
      bindHover(row, index, preview.hide);
      list.appendChild(row);
    });
    position();
  }

  function bindHover(row: HTMLElement, index: number, then: () => void): void {
    preview.bindRow(row, () => {
      if (pointerAtRest) return;
      root.dataset.gvInteraction = 'pointer';
      selectedIndex = index;
      renderSelectionState();
      then();
    });
  }

  function renderSelectionState(): void {
    list.querySelectorAll<HTMLElement>('.gv-pm-slash-option').forEach((option, index) => {
      const selected = index === selectedIndex;
      option.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected && typeof option.scrollIntoView === 'function') {
        option.scrollIntoView({ block: 'nearest' });
      }
    });
    syncGhost();
  }

  /** Keep the completion showing the row that Enter would actually take. */
  function syncGhost(): void {
    const prompt = results[selectedIndex];
    if (!activeQuery || root.hidden || !prompt?.name) {
      hideGhost();
      return;
    }
    showGhost(activeQuery, prompt.name, scheme());
  }

  function refresh(target: EventTarget | null): void {
    const input = inputFromTarget(target);
    if (!input) return;
    const query = readPromptQuery(input);
    if (!query) {
      close();
      return;
    }
    if (activeInput !== input) {
      stopWatching?.();
      stopWatching = watchSilentEdits(input, syncSilentEdit);
    }
    activeInput = input;
    activeQuery = query;
    selectedIndex = 0;
    render(matchSlashPrompts(items, query.query));
  }

  /** Follows a Lexical edit that fired no `input`. True when the list shown was out of date. */
  function syncSilentEdit(): boolean {
    if (!activeQuery || !isQueryStale(activeQuery)) return false;
    const rows = () => [...results.map((prompt) => prompt.id), ...actions.map((a) => a.label)];
    const chosen = rows()[selectedIndex];
    pointerAtRest = true;
    refresh(activeQuery.input);
    selectedIndex = Math.max(0, rows().indexOf(chosen));
    renderSelectionState();
    return true;
  }

  function onInput(event: Event): void {
    const input = inputFromTarget(event.target);
    if (!input) return;
    if (slashRefreshSuppressedInputs.has(input)) return;
    placements.afterInput(input);
    refresh(event.target);
  }

  function onKeydown(event: KeyboardEvent): void {
    const input = inputFromTarget(event.target);
    if (!input) return;
    if (isImeKeyEvent(event)) return;

    if (event.key === 'Home' && !event.shiftKey && !event.altKey && placements.has(input)) {
      // A selected prompt starts with an atomic contenteditable=false token.
      // Native Home can place the selection inside that token, where browsers
      // keep focus on the editor but do not paint a caret.
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      placeCaretAtInputStart(input);
      return;
    }

    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      !root.hidden &&
      activeInput === input
    ) {
      // Gemini can rebuild the editor while deleting, which means the ensuing
      // input event may no longer resolve to this active input. Invalidate the
      // old completion now; a still-valid slash query will reopen on input.
      close();
    }

    if ((event.key === 'Backspace' || event.key === 'Delete') && placements.removeSelected(input)) {
      return;
    }

    if (event.key === 'Backspace' && placements.backspace(input)) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      return;
    }

    if (!root.hidden && activeInput === input && count() > 0) {
      if (['ArrowDown', 'ArrowUp', 'Tab', 'Enter'].includes(event.key)) preview.cancelAim();
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        root.dataset.gvInteraction = 'keyboard';
        selectedIndex = (selectedIndex + (event.key === 'ArrowDown' ? 1 : count() - 1)) % count();
        renderSelectionState();
        return;
      }
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && !event.altKey)) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        if (syncSilentEdit()) return;
        // Tab takes the completion drawn past the caret and stops there; placing the
        // prompt outright opened a template's fill surface over a composer still reading `/a`.
        const selected = results[selectedIndex];
        if (
          event.key === 'Tab' &&
          activeQuery &&
          selected?.name &&
          ghostSuffix(activeQuery.query, selected.name) &&
          completeQuery(activeQuery, selected.name)
        ) {
          return;
        }
        confirm(selectedIndex, event);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
    }

    if (event.key === 'Escape' && !root.hidden) {
      close();
      return;
    }

    if (isSendKeyboardEvent(event, ctrlEnterSendEnabled ? 'ctrlEnter' : 'host')) {
      if (!placements.has(input)) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      expandTokensForSend(input);
      sendReplay.schedule(() => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            code: event.code || 'Enter',
            bubbles: true,
            cancelable: true,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey,
          }),
        );
      });
    }
  }

  function onBeforeInput(event: InputEvent): void {
    const input = inputFromTarget(event.target);
    if (!input) return;
    placements.noteEdit(input);
    afterSilentSlash(event, input, () => root.isConnected && refresh(input));
    if (!event.inputType.startsWith('delete')) return;
    if (!root.hidden && activeInput === input) close();
    placements.removeSelected(input);
  }

  function onPointerDown(event: Event): void {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(`#${ROOT_ID}, #${SLASH_PREVIEW_ID}`)) return;
    if (!target || !isInsideSlashInput(target)) close();
  }

  function onSubmit(event: Event): void {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    if (!form) return;
    const input = findSlashFormInput(form);
    if (!input || !placements.has(input)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    expandTokensForSend(input);
    const submitter = event instanceof SubmitEvent ? event.submitter : null;
    sendReplay.schedule(() => {
      if (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) {
        form.requestSubmit(submitter);
      } else {
        form.requestSubmit();
      }
    });
  }

  function onClick(event: Event): void {
    const target = event.target instanceof Element ? event.target : null;
    const button = target ? findClosestSendActionButton(target) : null;
    if (!button) return;
    const input = findPromptInputForSendButton(button, placements.has);
    if (!input) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    expandTokensForSend(input);
    sendReplay.schedule(() => button.click());
  }

  function onPointerOver(event: PointerEvent): void {
    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>(`.${TOKEN_CLASS}`) : null;
    if (target) preview.show(target, target.dataset.gvPromptText || target.textContent || '');
  }

  function onPointerOut(event: PointerEvent): void {
    const target = event.target instanceof Element ? event.target.closest(`.${TOKEN_CLASS}`) : null;
    if (target) preview.scheduleHide();
  }

  function onStorageChanged(
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ): void {
    if (area === 'sync' && changes[StorageKeys.CTRL_ENTER_SEND]) {
      if (!effectiveSendKey.isFollowing()) {
        ctrlEnterSendEnabled = changes[StorageKeys.CTRL_ENTER_SEND].newValue === true;
      }
      return;
    }
    if (area !== 'local') return;
    const change = changes[StorageKeys.PROMPT_ITEMS];
    if (!change || !Array.isArray(change.newValue)) return;
    items = change.newValue.filter(isPromptItem);
    if (activeInput && activeQuery) render(matchSlashPrompts(items, activeQuery.query));
  }

  const onScrollOrResize = () => position();
  document.addEventListener('input', onInput, true);
  document.addEventListener('beforeinput', onBeforeInput, true);
  document.addEventListener('keydown', onKeydown, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('submit', onSubmit, true);
  document.addEventListener('pointerover', onPointerOver, true);
  document.addEventListener('pointerout', onPointerOut, true);
  document.addEventListener('selectionchange', placements.syncSelection);
  document.addEventListener('scroll', onScrollOrResize, {
    capture: true,
    passive: true,
  });
  window.addEventListener('resize', onScrollOrResize, { passive: true });
  browser.storage.onChanged.addListener(onStorageChanged);

  return {
    destroy: () => {
      sendReplay.destroy();
      effectiveSendKey.stop();
      templateFill?.close();
      templateFill = null;
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('beforeinput', onBeforeInput, true);
      document.removeEventListener('keydown', onKeydown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('selectionchange', placements.syncSelection);
      document.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      browser.storage.onChanged.removeListener(onStorageChanged);
      close();
      placements.destroy();
      root.remove();
      preview.destroy();
      removeGhost();
    },
  };
}

export async function startStoredPromptSlashCommand(
  scheme: () => PromptScheme,
): Promise<SlashPromptController> {
  const [stored, sendMode] = await Promise.all([
    promptStorageService.get<PromptItem[]>(StorageKeys.PROMPT_ITEMS),
    browser.storage.sync
      .get({ [StorageKeys.CTRL_ENTER_SEND]: false })
      .catch(() => ({ [StorageKeys.CTRL_ENTER_SEND]: false })),
  ]);
  return startPromptSlashCommand({
    scheme,
    initialItems: stored.success && Array.isArray(stored.data) ? stored.data : [],
    initialCtrlEnterSend: sendMode[StorageKeys.CTRL_ENTER_SEND] === true,
  });
}

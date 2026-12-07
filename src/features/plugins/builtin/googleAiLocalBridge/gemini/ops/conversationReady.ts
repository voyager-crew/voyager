/**
 * `conversation.ready` for Gemini Web (`gemini.google.com`):
 * waits for the composer (or detects unauthenticated login prompt), verifies
 * expected conversationId, optionally activates Temporary Chat, and enforces
 * `ensureMode` (`'chat'` vs `'task'`) via Gemini's segmented mode switcher.
 */
import type { ConversationReadyParams, ConversationReadyResult } from '@/features/bridge/protocol';

import { isVisuallyVisible, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  findGeminiComposerField,
  findGeminiModeButtons,
  findGeminiSidebarOpenToggle,
  hasGeminiLoginControl,
  isButtonClickable,
  readGeminiConversationId,
  readGeminiMode,
} from '../pageReaders';

const SHELL_TIMEOUT_MS = 30_000;
const MODE_SWITCH_TIMEOUT_MS = 5_000;
const TEMP_CHAT_TIMEOUT_MS = 5_000;

function findTempChatButton(): HTMLButtonElement | null {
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

function isTempChatActive(btn: HTMLButtonElement | null): boolean {
  if (location.pathname.includes('/temp')) return true;
  if (!btn) return false;
  return (
    btn.getAttribute('aria-pressed') === 'true' ||
    btn.classList.contains('active') ||
    btn.classList.contains('is-active')
  );
}

export async function runGeminiConversationReady(
  { ctx }: SiteOpContext,
  params: ConversationReadyParams,
): Promise<ConversationReadyResult> {
  const shell = await ctx.waitFor(
    () => {
      const field = findGeminiComposerField();
      if (field) return { field };
      if (hasGeminiLoginControl()) return { field: null };
      return null;
    },
    { timeoutMs: budgetRemaining(ctx, SHELL_TIMEOUT_MS) },
  );
  if (!shell) return ctx.fail('timeout', 'The Gemini composer did not appear.');
  if (!shell.field) return ctx.fail('login-required', 'Gemini is not signed in on this tab.');

  const expected = params.expect?.conversationId;
  const checkConversation = (): string | null => {
    const conversationId = readGeminiConversationId();
    if (expected !== undefined && expected !== conversationId) {
      ctx.fail('unverified', 'The tab shows another conversation.', {
        expected,
        actual: conversationId,
      });
    }
    return conversationId;
  };
  checkConversation();

  let tempChatActivated = false;
  if (params.tempChat) {
    let tempBtn = findTempChatButton();
    if (!tempBtn) {
      let sidebarClicked = false;
      tempBtn = await ctx.waitFor(
        () => {
          const btn = findTempChatButton();
          if (btn) return btn;
          if (!sidebarClicked) {
            const toggle = findGeminiSidebarOpenToggle();
            if (toggle && isButtonClickable(toggle)) {
              sidebarClicked = true;
              ctx.click(toggle);
            }
          }
          return null;
        },
        { timeoutMs: budgetRemaining(ctx, TEMP_CHAT_TIMEOUT_MS) },
      );
    }
    if (!tempBtn) {
      return ctx.fail('mode-unavailable', 'The Temporary Chat button was not found on Gemini.');
    }
    if (!isTempChatActive(tempBtn)) {
      ctx.allowRoute('/app');
      ctx.click(tempBtn);
      const readyAfterTemp = await ctx.waitFor(
        () => {
          const field = findGeminiComposerField();
          const btn = findTempChatButton();
          return field && (isTempChatActive(btn) || location.pathname !== '') ? field : null;
        },
        { timeoutMs: budgetRemaining(ctx, TEMP_CHAT_TIMEOUT_MS) },
      );
      if (!readyAfterTemp) {
        ctx.fail('mode-unavailable', 'Gemini did not confirm Temporary Chat activation.');
      }
      tempChatActivated = true;
    } else {
      tempChatActivated = true;
    }
  }

  const rawTarget = params.ensureMode ?? 'chat';
  if (rawTarget !== 'chat' && rawTarget !== 'task') {
    return ctx.fail('mode-unavailable', `Gemini does not support ${rawTarget} mode.`, {
      mode: readGeminiMode(),
      target: rawTarget,
    });
  }
  const target: 'chat' | 'task' = rawTarget;

  let mode = readGeminiMode();
  let switchedMode: ConversationReadyResult['switchedMode'];
  if (mode !== target) {
    if (expected !== undefined) {
      return ctx.fail(
        'mode-unavailable',
        `This conversation is in ${mode} mode, not ${target} mode; an existing conversation cannot be switched.`,
        { mode, target, conversationId: expected },
      );
    }
    const buttons = findGeminiModeButtons();
    const targetButton = buttons[target];
    if (!targetButton) {
      return ctx.fail('mode-unavailable', `Gemini ${target} mode switch was not found.`, {
        mode,
        target,
      });
    }
    const from = mode === 'unknown' ? (target === 'chat' ? 'task' : 'chat') : mode;
    ctx.click(targetButton);
    const confirmed = await ctx.waitFor(() => (readGeminiMode() === target ? target : null), {
      timeoutMs: budgetRemaining(ctx, MODE_SWITCH_TIMEOUT_MS),
    });
    if (!confirmed) {
      return ctx.fail('mode-unavailable', `Gemini did not confirm switching to ${target} mode.`, {
        from,
        to: target,
      });
    }
    mode = confirmed;
    if (from !== target) switchedMode = { from, to: target };
  }

  return {
    url: location.href,
    conversationId: checkConversation(),
    loggedIn: true,
    mode,
    evidence: {
      lang: document.documentElement.lang,
      tempChat: tempChatActivated,
    },
    ...(switchedMode ? { switchedMode } : {}),
  };
}

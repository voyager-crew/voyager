/**
 * `conversation.ready` for Gemini Web (`gemini.google.com`):
 * waits for the composer (or detects unauthenticated login prompt), verifies
 * expected conversationId, optionally activates Temporary Chat, and enforces
 * `ensureMode` (`'chat'` vs `'task'`) via Gemini's segmented mode switcher.
 */
import type { ConversationReadyParams, ConversationReadyResult } from '@/features/bridge/protocol';

import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  findGeminiComposerField,
  findGeminiTempChatButton as findTempChatButton,
  findGeminiModeButtons,
  findGeminiSidebarOpenToggle,
  hasGeminiLoginControl,
  isButtonClickable,
  isGeminiTempChatActive as isTempChatActive,
  noteGeminiTempChatRequested,
  readGeminiConversationId,
  readGeminiMode,
} from '../pageReaders';

const SHELL_TIMEOUT_MS = 30_000;
const MODE_SWITCHER_HYDRATE_TIMEOUT_MS = 4_000;
const MODE_SWITCH_TIMEOUT_MS = 5_000;
const TEMP_CHAT_TIMEOUT_MS = 5_000;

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

  let tempChatActivated = isTempChatActive(findTempChatButton());
  let tempChatConfirmed = tempChatActivated;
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
      // Wait for a pressed Temporary Chat marker. Those markers are not proven on every Gemini
      // UI, so a composer alone still continues; `tempChatConfirmed` reports which happened.
      tempChatConfirmed =
        (await ctx.waitFor(
          () => (findGeminiComposerField() && isTempChatActive(findTempChatButton()) ? true : null),
          { timeoutMs: budgetRemaining(ctx, TEMP_CHAT_TIMEOUT_MS) },
        )) === true;
      if (!tempChatConfirmed && !findGeminiComposerField()) {
        ctx.fail('mode-unavailable', 'Gemini did not confirm Temporary Chat activation.');
      }
      tempChatActivated = true;
    } else {
      tempChatActivated = true;
      tempChatConfirmed = true;
    }
  }
  // composer.send has no id to wait for in a Temporary Chat; carry the caller's intent to it.
  if (!params.restore) noteGeminiTempChatRequested(params.tempChat === true && tempChatActivated);

  const target = params.ensureMode ?? (expected === undefined ? 'chat' : undefined);
  let mode = readGeminiMode();
  let switchedMode: ConversationReadyResult['switchedMode'];
  const evidence: Record<string, unknown> = {
    lang: document.documentElement.lang,
    tempChat: tempChatActivated,
    ...(params.tempChat ? { tempChatConfirmed } : {}),
  };

  if (target !== undefined && target !== 'chat' && target !== 'task') {
    return ctx.fail('mode-unavailable', `Gemini does not support ${target} mode.`, {
      mode,
      target,
    });
  }

  if (target === 'task' && tempChatActivated) {
    return ctx.fail('mode-unavailable', 'Gemini Temporary Chat does not support task mode.');
  }

  if (expected !== undefined) {
    if (target !== undefined && mode !== target) {
      return ctx.fail(
        'mode-unavailable',
        `This conversation is in ${mode} mode, not ${target} mode; an existing conversation cannot be switched.`,
        { mode, target, conversationId: expected },
      );
    }
  } else if (tempChatActivated) {
    mode = 'chat';
  } else if (target !== undefined) {
    const initialButtons = findGeminiModeButtons();
    let targetButton: HTMLButtonElement | null = initialButtons[target];
    // Wait up to 4s for segmented switcher hydration only when switching to Task or away from non-chat.
    if (target === 'task' || mode !== target) {
      targetButton ??= await ctx.waitFor(() => findGeminiModeButtons()[target], {
        timeoutMs: budgetRemaining(ctx, MODE_SWITCHER_HYDRATE_TIMEOUT_MS),
      });
      mode = readGeminiMode();
    }
    const currentButtons = findGeminiModeButtons();
    evidence.modeSwitcherPresent = Boolean(currentButtons.chat || currentButtons.task);

    if (!targetButton) {
      if (target === 'task' || mode !== 'chat') {
        return ctx.fail('mode-unavailable', `Gemini ${target} mode switch was not found.`, {
          mode,
          target,
        });
      }
    } else if (mode !== target) {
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
  }

  return {
    url: location.href,
    conversationId: checkConversation(),
    loggedIn: true,
    mode,
    evidence,
    ...(switchedMode ? { switchedMode } : {}),
  };
}

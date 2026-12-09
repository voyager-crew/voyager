/**
 * `composer.send` (leased) for AI Studio: fill the textarea (value plus an
 * `input` event, or Run stays disabled), click Run / Generate once, then
 * confirm the run started. A new chat has no id until it is saved after its
 * reply, and a music session never has one: both answer with a placeholder
 * id marked `ephemeral` (see `TurnsWaitReplyResult.conversation`).
 */
import {
  type ComposerSendParams,
  type ComposerSendResult,
  bridgeError,
} from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import { OpFailure, budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { RECENT_INPUT_MS } from '../../shared/siteHelpers';
import {
  AISTUDIO_MUSIC_ID,
  AISTUDIO_NEW_CHAT_ID,
  aiStudioComposerRootOf,
  aiStudioRouteMatches,
  findAiStudioComposerField,
  findAiStudioRunButton,
  isAiStudioMusicPage,
  isAiStudioRunEnabled,
  isAiStudioRunning,
  readAiStudioDraft,
  readAiStudioPromptId,
} from '../pageReaders';
import { setFieldValue } from '../settingsControls';
import { readAiStudioSong, readAiStudioTurns } from '../turnReaders';
import { failOnPaymentGate } from './conversationReady';

const COMPOSER_TIMEOUT_MS = 10_000;
/** Run stays disabled while an attachment uploads. */
const RUN_ENABLED_TIMEOUT_MS = 60_000;
const CONFIRM_TIMEOUT_MS = 20_000;

export async function runAiStudioComposerSend(
  { ctx, activity }: SiteOpContext,
  params: ComposerSendParams,
): Promise<ComposerSendResult> {
  failOnPaymentGate(ctx);
  if (params.expect && !aiStudioRouteMatches(params.expect.conversationId)) {
    ctx.fail('unverified', 'The AI Studio tab shows another prompt.', {
      expected: params.expect.conversationId,
      actual: readAiStudioPromptId(),
    });
  }
  const field = await ctx.waitFor(findAiStudioComposerField, {
    timeoutMs: budgetRemaining(ctx, COMPOSER_TIMEOUT_MS),
  });
  if (!field) return ctx.fail('selector-missing', 'The AI Studio composer was not found.');
  if (readAiStudioDraft(field) !== '') {
    ctx.fail('composer-busy', 'The AI Studio composer holds a draft.', { reason: 'draft' });
  }
  if (activity.hadRecentUserInput(RECENT_INPUT_MS)) {
    ctx.fail('composer-busy', 'The person is using the AI Studio composer.', {
      reason: 'recent-input',
    });
  }
  if (isAiStudioRunning()) {
    ctx.fail('composer-busy', 'AI Studio is still running a prompt.', { reason: 'generating' });
  }

  const music = isAiStudioMusicPage();
  const root = aiStudioComposerRootOf(field);
  const userKeys = new Set(
    readAiStudioTurns()
      .filter((turn) => turn.role === 'user')
      .map((turn) => turn.key),
  );
  const songBefore = readAiStudioSong()?.key ?? 'none';

  field.focus();
  setFieldValue(ctx, field, params.text);
  let run: HTMLElement;
  try {
    if (readAiStudioDraft(field) !== normalizeForCompare(params.text)) {
      ctx.fail('unverified', 'The AI Studio composer did not take the prompt.', { stage: 'fill' });
    }
    const enabled = await ctx.waitFor(
      () => {
        const button = findAiStudioRunButton(root);
        return isAiStudioRunEnabled(button) ? button : null;
      },
      { timeoutMs: budgetRemaining(ctx, RUN_ENABLED_TIMEOUT_MS), recheckMs: 250 },
    );
    if (!enabled) return ctx.fail('selector-missing', 'The AI Studio Run button stayed disabled.');
    run = enabled;
  } catch (error) {
    if (!activity.hadRecentUserInput(RECENT_INPUT_MS)) {
      try {
        setFieldValue(ctx, field, '');
      } catch {
        // The op already ended; leave the draft.
      }
    }
    throw error;
  }

  ctx.click(run);
  ctx.endPageEvents();

  const confirmed = await ctx.waitFor(
    () => {
      if (music) {
        const song = readAiStudioSong()?.key ?? 'none';
        return isAiStudioRunning() || song !== songBefore ? { userTurnKey: songBefore } : null;
      }
      const fresh = readAiStudioTurns().find(
        (turn) => turn.role === 'user' && !userKeys.has(turn.key),
      );
      return fresh ? { userTurnKey: fresh.key } : null;
    },
    { timeoutMs: budgetRemaining(ctx, CONFIRM_TIMEOUT_MS), recheckMs: 250 },
  );
  if (!confirmed) {
    throw new OpFailure(
      bridgeError('send-unverified', 'AI Studio Run was pressed but could not be confirmed.', {
        sent: 'unknown',
      }),
    );
  }

  const promptId = readAiStudioPromptId();
  const conversationId = music ? AISTUDIO_MUSIC_ID : (promptId ?? AISTUDIO_NEW_CHAT_ID);
  return {
    conversationId,
    url: location.href,
    // Music: the song the player held before, so the wait knows the new one.
    userTurnKey: music ? `music-after:${confirmed.userTurnKey}` : confirmed.userTurnKey,
    ...(promptId === null || music ? { ephemeral: true } : {}),
  };
}

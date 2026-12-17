/**
 * `composer.send` (leased) for Flow Music (`www.flowmusic.app`).
 */
import {
  type ComposerSendParams,
  type ComposerSendResult,
  bridgeError,
} from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import { OpFailure, budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { RECENT_INPUT_MS, chipMatchesName, isButtonClickable } from '../../shared/siteHelpers';
import {
  DEFAULT_FLOWMUSIC_CONVERSATION_ID,
  findFlowMusicComposerField,
  findFlowMusicSendButton,
  flowMusicComposerRootOf,
  flowMusicRouteMatches,
  hasFlowMusicBusy,
  readAudioElements,
  readFlowMusicAttachmentChips,
  readFlowMusicChatParts,
  readFlowMusicConversationId,
  readFlowMusicDraft,
  readFlowMusicTrackCards,
  readFlowMusicUserTurns,
  readTurnKey,
} from '../pageReaders';

const COMPOSER_TIMEOUT_MS = 10_000;
const FILL_CONFIRM_MS = 1_500;
const SEND_ENABLED_TIMEOUT_MS = 5_000;
const CONFIRM_TIMEOUT_MS = 15_000;
const SESSION_ID_WAIT_MS = 2_500;
const TURN_KEY_WAIT_MS = 5_000;

export async function runFlowMusicComposerSend(
  { ctx, activity }: SiteOpContext,
  params: ComposerSendParams,
): Promise<ComposerSendResult> {
  if (params.expect && !flowMusicRouteMatches(params.expect.conversationId)) {
    ctx.fail('unverified', 'The Flow Music tab shows another session.', {
      expected: params.expect.conversationId,
      actual: readFlowMusicConversationId(),
    });
  }

  const field = await ctx.waitFor(() => findFlowMusicComposerField(), {
    timeoutMs: budgetRemaining(ctx, COMPOSER_TIMEOUT_MS),
  });
  if (!field) return ctx.fail('selector-missing', 'Flow Music composer was not found.');

  const root = flowMusicComposerRootOf(field);
  if (readFlowMusicDraft(field) !== '') {
    ctx.fail('composer-busy', 'Flow Music composer holds a draft.', {
      reason: 'draft',
    });
  }
  const expected = params.expectAttachments ?? [];
  const chips = readFlowMusicAttachmentChips(root);
  if (expected.length === 0 && chips.length > 0) {
    ctx.fail('composer-busy', 'Flow Music composer holds attachments.', {
      reason: 'attachments',
    });
  }
  if (expected.length > 0) {
    const missing = expected.filter((n) => !chips.some((c) => chipMatchesName(c, n)));
    if (missing.length > 0) {
      ctx.fail('attachment-rejected', 'An expected attachment is missing in Flow Music.', {
        missing,
      });
    }
  }
  if (activity.hadRecentUserInput(RECENT_INPUT_MS)) {
    ctx.fail('composer-busy', 'The person is using Flow Music composer.', {
      reason: 'recent-input',
    });
  }
  if (hasFlowMusicBusy()) {
    ctx.fail('composer-busy', 'Flow Music is still generating.', {
      reason: 'generating',
    });
  }

  // The redesigned chat shows each sent message as a user part: only that proves
  // a send. An emptied composer does not: the chat's own load also empties it.
  const chatLayout = readFlowMusicChatParts().length > 0;
  const baselineUsers = readFlowMusicUserTurns().length;
  const baselineAudio = readAudioElements().length;
  const baselineTracks = readFlowMusicTrackCards().length;
  const wanted = normalizeForCompare(params.text);

  ctx.insertText(field, params.text);
  let sendBtn: HTMLElement;
  try {
    const filled = await ctx.waitFor(() => (readFlowMusicDraft(field) === wanted ? true : null), {
      timeoutMs: budgetRemaining(ctx, FILL_CONFIRM_MS),
    });
    if (!filled) {
      ctx.fail('unverified', 'Flow Music composer did not take the prompt.', {
        stage: 'fill',
      });
    }
    const candidate = await ctx.waitFor(
      () => {
        const btn = findFlowMusicSendButton(field);
        return isButtonClickable(btn) ? btn : null;
      },
      { timeoutMs: budgetRemaining(ctx, SEND_ENABLED_TIMEOUT_MS) },
    );
    if (!candidate) {
      return ctx.fail('selector-missing', 'Flow Music Send button did not become enabled.');
    }
    sendBtn = candidate;
  } catch (error) {
    if (!activity.hadRecentUserInput(RECENT_INPUT_MS) && readFlowMusicDraft(field) === wanted) {
      try {
        ctx.clearText(field);
      } catch {
        // ignore
      }
    }
    throw error;
  }

  ctx.allowRoute('/session');
  ctx.click(sendBtn);
  ctx.endPageEvents();

  const confirmed = await ctx.waitFor(
    () => {
      if (readFlowMusicConversationId()) ctx.allowRoute(location.pathname);
      const users = readFlowMusicUserTurns();
      const hasNewUser = users.length > baselineUsers;
      const started =
        hasNewUser ||
        (!chatLayout &&
          (readFlowMusicDraft(field) === '' ||
            hasFlowMusicBusy() ||
            readAudioElements().length > baselineAudio ||
            readFlowMusicTrackCards().length > baselineTracks));
      if (!started) return null;
      const newest = users.at(-1);
      const userTurnKey = newest
        ? readTurnKey(newest, 'fm-user', users.length - 1)
        : `fm-batch-${baselineUsers}-${baselineAudio}-${baselineTracks}`;
      return {
        conversationId: readFlowMusicConversationId(),
        userTurnKey,
      };
    },
    { timeoutMs: budgetRemaining(ctx, CONFIRM_TIMEOUT_MS) },
  );
  if (!confirmed) {
    throw new OpFailure(
      bridgeError('send-unverified', 'Flow Music Send was pressed but could not be confirmed.', {
        sent: 'unknown',
      }),
    );
  }

  // A sent message can show before the server gives it its `data-turn-key`.
  let userTurnKey = confirmed.userTurnKey;
  if (chatLayout) {
    const keyed = await ctx.waitFor(
      () => readFlowMusicUserTurns()[baselineUsers]?.getAttribute('data-turn-key')?.trim() || null,
      { timeoutMs: budgetRemaining(ctx, TURN_KEY_WAIT_MS), recheckMs: 250 },
    );
    if (keyed) userTurnKey = keyed;
  }

  let conversationId = confirmed.conversationId ?? readFlowMusicConversationId();
  if (!conversationId) {
    const settledId = await ctx.waitFor(
      () => {
        const id = readFlowMusicConversationId();
        if (id) ctx.allowRoute(location.pathname);
        return id;
      },
      { timeoutMs: budgetRemaining(ctx, SESSION_ID_WAIT_MS), recheckMs: 250 },
    );
    conversationId = settledId ?? DEFAULT_FLOWMUSIC_CONVERSATION_ID;
  }

  // New sessions stay on `/session?…` with no id in the address: the placeholder
  // serves this run's turn ops only; `turns.waitReply` reports the id if one appears.
  return {
    conversationId,
    url: location.href,
    userTurnKey,
    ...(conversationId === DEFAULT_FLOWMUSIC_CONVERSATION_ID ? { ephemeral: true } : {}),
  };
}

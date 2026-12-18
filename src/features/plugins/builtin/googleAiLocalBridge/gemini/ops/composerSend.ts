import {
  type BridgeError,
  type ComposerSendParams,
  type ComposerSendResult,
  bridgeError,
} from '@/features/bridge/protocol';

/**
 * `composer.send` (leased) for Gemini Web (`gemini.google.com`):
 * verifies the composer is free, inserts text into `.ql-editor`, waits for
 * the send button to enable, clicks once, and confirms both the new user
 * turn in the DOM and the settled conversationId in the URL.
 */
import { normalizeForCompare } from '../../shared/domUtils';
import { OpFailure, OpTermination, budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  GEMINI_TEMP_CONVERSATION_ID,
  findGeminiComposerField,
  findGeminiSendControl,
  geminiComposerRootOf,
  geminiConversationMatches,
  hasGeminiStopControl,
  isButtonClickable,
  isGeminiComposerSettling,
  isGeminiTempChatActive,
  isGeminiTempChatOffered,
  isGeminiTempChatRequested,
  isGeminiTempChatUnconfirmed,
  noteGeminiTempChatRequested,
  wasGeminiTempChatRequested,
  readComposerDraft,
  readGeminiAttachmentChips,
  readGeminiConversationId,
  readGeminiTurnConversationId,
  readGeminiMode,
  readGeminiUserTurns,
  readUserTurnKey,
} from '../pageReaders';
import { isGeminiSentPrompt, noteGeminiSentPrompt } from '../sentPrompt';
import { createComposerExpander } from './collapsedComposer';
import { readGeminiSavedChatId, waitForGeminiHistory } from './historyReady';
import { waitForGeminiPageLoad } from './pageLoad';

export const RECENT_INPUT_MS = 8_000;
const COMPOSER_TIMEOUT_MS = 10_000;
const FILL_CONFIRM_MS = 1_500;
const SEND_NUDGE_AFTER_MS = 1_000;
const SEND_ENABLED_TIMEOUT_MS = 8_000;
const TEMP_CHAT_SETTLE_MS = 4_000;
const ID_PENDING_MARGIN_MS = 2_000;
const CONFIRM_MIN_MS = 5_000;
const CONFIRM_MAX_MS = 60_000;

const isSyntheticUserKey = (k: string): boolean => /^gemini-user-\d+$/.test(k);

function sendUnverified(cause: BridgeError | null, details: Record<string, unknown>): never {
  throw new OpFailure(
    bridgeError('send-unverified', 'The send was pressed but could not be confirmed.', {
      sent: 'unknown',
      ...details,
      ...(cause ? { cause: cause.code } : {}),
    }),
  );
}

function attachmentMatches(chips: readonly HTMLElement[], name: string): boolean {
  const needle = normalizeForCompare(name).toLowerCase();
  return chips.some((chip) =>
    normalizeForCompare(
      [chip.textContent, chip.getAttribute('aria-label'), chip.getAttribute('title')]
        .filter(Boolean)
        .join(' '),
    )
      .toLowerCase()
      .includes(needle),
  );
}

export async function runGeminiComposerSend(
  { ctx, activity }: SiteOpContext,
  params: ComposerSendParams,
): Promise<ComposerSendResult> {
  if (params.expect && !geminiConversationMatches(params.expect.conversationId)) {
    ctx.fail('unverified', 'The tab shows another conversation.', {
      reason: 'conversation-mismatch',
      expected: params.expect.conversationId,
      actual: readGeminiConversationId(),
    });
  }

  // A send clicked before `load` is dropped and the prompt stays in the composer.
  await waitForGeminiPageLoad(ctx);
  // A saved chat: its history must be on screen before the baseline below is taken.
  const openChatId = readGeminiSavedChatId();
  if (openChatId !== null) await waitForGeminiHistory(ctx, openChatId);

  const field = await ctx.waitFor(
    createComposerExpander(ctx).probe(() => {
      const found = findGeminiComposerField();
      return found && !isGeminiComposerSettling(found) ? found : null;
    }),
    { timeoutMs: budgetRemaining(ctx, COMPOSER_TIMEOUT_MS) },
  );
  if (!field) return ctx.fail('selector-missing', 'The Gemini composer was not found.');

  const root = geminiComposerRootOf(field);
  const expected = params.expectAttachments ?? [];

  if (readComposerDraft(field) !== '') {
    ctx.fail('composer-busy', 'The composer holds a draft.', { reason: 'draft' });
  }
  const checkAttachments = (): void => {
    const chips = readGeminiAttachmentChips(root);
    if (expected.length === 0) {
      if (chips.length > 0) {
        ctx.fail('composer-busy', 'The composer holds attachments.', { reason: 'attachments' });
      }
      return;
    }
    const missing = expected.filter((name) => !attachmentMatches(chips, name));
    if (missing.length > 0) {
      ctx.fail('attachment-rejected', 'An expected attachment is not in the composer.', {
        missing,
      });
    }
    if (chips.length > expected.length) {
      ctx.fail('composer-busy', 'The composer holds extra attachments.', {
        reason: 'attachments',
        expected: expected.length,
        observed: chips.length,
      });
    }
  };
  checkAttachments();

  if (activity.hadRecentUserInput(RECENT_INPUT_MS)) {
    ctx.fail('composer-busy', 'The person is using the composer.', { reason: 'recent-input' });
  }
  if (hasGeminiStopControl()) {
    ctx.fail('composer-busy', 'Gemini is still writing a reply.', { reason: 'generating' });
  }

  const baselineTurns = readGeminiUserTurns();
  const baseline = new Set(baselineTurns.map((el, i) => readUserTurnKey(el, i)));
  // Older history can hydrate above and shift a positional key: a turn on screen before
  // the send is never ours, whatever its key has become.
  const baselineHosts = new WeakSet<HTMLElement>(baselineTurns);
  const wanted = normalizeForCompare(params.text);
  const startId = readGeminiConversationId();
  // Temporary Chat was asked for but has turned off (e.g. while the page loaded): a send
  // now would be saved to history.
  const tempWanted =
    params.expect?.conversationId === GEMINI_TEMP_CONVERSATION_ID || wasGeminiTempChatRequested();
  // `onSend`: the last look before the prompt leaves needs positive Temporary Chat
  // evidence, since a private prompt must never reach a saved chat.
  const checkTempChat = (onSend: boolean): void => {
    if (!tempWanted) return;
    if (isGeminiTempChatOffered() || (onSend && isGeminiTempChatUnconfirmed(true))) {
      ctx.fail('mode-unavailable', 'Gemini Temporary Chat turned off before the send.', {
        reason: 'temp-chat-unconfirmed',
      });
    }
  };
  checkTempChat(false);
  // The caller's intent comes first: Gemini's Temporary Chat markers are only a fallback.
  const tempIntended =
    params.expect?.conversationId === GEMINI_TEMP_CONVERSATION_ID || isGeminiTempChatRequested();

  ctx.insertText(field, params.text);
  const takeBackPrompt = (): void => {
    if (activity.hadRecentUserInput(RECENT_INPUT_MS)) return;
    if (readComposerDraft(field) !== wanted) return;
    try {
      ctx.clearText(field);
    } catch {
      // Terminated op may not touch page.
    }
  };

  let button: HTMLElement;
  try {
    const filled = await ctx.waitFor(() => (readComposerDraft(field) === wanted ? true : null), {
      timeoutMs: budgetRemaining(ctx, FILL_CONFIRM_MS),
    });
    if (!filled) {
      ctx.fail('unverified', 'The Gemini composer did not take the prompt as written.', {
        stage: 'fill',
      });
    }

    const waitEnabledStart = ctx.now();
    const probeSendButton = (): HTMLElement | null => {
      const btn = findGeminiSendControl(field);
      return isButtonClickable(btn) ? btn : null;
    };
    let candidate = await ctx.waitFor(probeSendButton, {
      timeoutMs: Math.min(SEND_NUDGE_AFTER_MS, budgetRemaining(ctx, SEND_ENABLED_TIMEOUT_MS)),
    });
    if (!candidate) {
      const remaining = Math.min(
        Math.max(0, SEND_ENABLED_TIMEOUT_MS - (ctx.now() - waitEnabledStart)),
        budgetRemaining(ctx, SEND_ENABLED_TIMEOUT_MS),
      );
      if (remaining > 0) {
        if (readComposerDraft(field) === wanted) {
          ctx.dispatch(
            field,
            new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '' }),
          );
        }
        candidate = await ctx.waitFor(probeSendButton, { timeoutMs: remaining });
      }
    }
    if (!candidate)
      return ctx.fail('selector-missing', 'The Gemini send button did not become enabled.');
    button = candidate;

    if (activity.hadRecentUserInput(RECENT_INPUT_MS) || readComposerDraft(field) !== wanted) {
      ctx.fail('composer-busy', 'The person is using the composer.', { reason: 'recent-input' });
    }
    checkAttachments();
    // Last look before the prompt leaves: it must not go into saved history.
    checkTempChat(true);
  } catch (error) {
    takeBackPrompt();
    throw error;
  }

  ctx.click(button);
  ctx.endPageEvents();

  let userTurnKey: string | null = null;
  let firstOursAt: number | null = null;
  let ourIndex = -1;
  let conversationId: string | null = null;
  const confirmMs = Math.min(
    CONFIRM_MAX_MS,
    Math.max(CONFIRM_MIN_MS, ctx.grant.deadline - ctx.now()),
  );
  // Last moment to report a confirmed send whose /app/<id> has not appeared yet.
  const idPendingAt =
    ctx.now() + Math.max(0, budgetRemaining(ctx, confirmMs) - ID_PENDING_MARGIN_MS);

  try {
    const confirmed = await ctx.waitFor(
      () => {
        const currentId = readGeminiConversationId();
        if (startId !== null && currentId !== startId) {
          return { left: true as const };
        }
        conversationId = currentId;
        const users = readGeminiUserTurns();
        const lastIdx = users.length - 1;
        const newest = lastIdx >= 0 ? users[lastIdx] : null;
        const key = newest ? readUserTurnKey(newest, lastIdx) : '';
        const prev = lastIdx > 0 ? users[lastIdx - 1] : null;
        const prevKey = prev ? readUserTurnKey(prev, lastIdx - 1) : null;
        const before = prev
          ? { host: prev, key: prevKey && !isSyntheticUserKey(prevKey) ? prevKey : null }
          : null;
        const ours = Boolean(
          newest &&
          key &&
          !baseline.has(key) &&
          !baselineHosts.has(newest) &&
          isGeminiSentPrompt(newest, wanted),
        );
        if (ours) {
          if (firstOursAt === null) {
            firstOursAt = ctx.now();
            ourIndex = lastIdx;
          }
          // Gemini can swap a pending turn's native key for another as its metadata arrives:
          // the same place in the list is the same turn, so follow the new key.
          if (
            userTurnKey === null ||
            (!isSyntheticUserKey(key) && (isSyntheticUserKey(userTurnKey) || lastIdx === ourIndex))
          ) {
            userTurnKey = key;
          }
        }
        const holds = ours && key === userTurnKey;
        const fresh = startId !== null || tempIntended || users.length === 1;
        if (!holds || !fresh) return null;
        // A new chat's id needs Gemini's own proof on our turn: the URL can lead the page,
        // e.g. while the person opens another chat.
        if (conversationId && newest) {
          // A saved chat's URL counts unless Gemini's own stamp on our turn names another chat.
          const stamped = readGeminiTurnConversationId(newest);
          const owner = startId === null ? stamped : (stamped ?? conversationId);
          if (owner === conversationId) {
            return { left: false as const, userTurnKey: key, host: newest, before, conversationId };
          }
          if (owner !== null) return { left: true as const, owner };
        }
        // A Temporary Chat never gets /app/<id>. A new chat can take longer than this op's
        // budget to get one (background tab, long reply): keep waiting, then report the
        // placeholder, and turns.waitReply hands back the real id.
        const temporary =
          firstOursAt !== null &&
          ctx.now() - firstOursAt >= TEMP_CHAT_SETTLE_MS &&
          (tempIntended || isGeminiTempChatActive());
        if (startId === null && (temporary || ctx.now() >= idPendingAt)) {
          return {
            left: false as const,
            userTurnKey: key,
            host: newest,
            before,
            conversationId: GEMINI_TEMP_CONVERSATION_ID,
          };
        }
        return null;
      },
      { timeoutMs: confirmMs, recheckMs: 300 },
    );
    if (confirmed && !confirmed.left) {
      // A saved chat: a later send in this tab must not inherit an old Temporary Chat request.
      if (confirmed.conversationId !== GEMINI_TEMP_CONVERSATION_ID) {
        noteGeminiTempChatRequested(false);
      }
      noteGeminiSentPrompt(confirmed.userTurnKey, wanted, confirmed.before, confirmed.host);
      // A placeholder id cannot be reopened: callers must not pass it to conversation.open.
      return {
        conversationId: confirmed.conversationId,
        url: location.href,
        userTurnKey: confirmed.userTurnKey,
        ...(confirmed.conversationId === GEMINI_TEMP_CONVERSATION_ID ? { ephemeral: true } : {}),
      };
    }
    return sendUnverified(null, {
      userTurnKey,
      conversationId,
      mode: readGeminiMode(),
      ...(confirmed?.left
        ? 'owner' in confirmed
          ? { reason: 'conversation-mismatch', turnConversationId: confirmed.owner }
          : { reason: 'conversation-changed' }
        : {}),
    });
  } catch (error) {
    // Already the answer, with its reason: do not wrap it again.
    if (error instanceof OpFailure && error.error.code === 'send-unverified') throw error;
    const cause = error instanceof OpTermination || error instanceof OpFailure ? error.error : null;
    return sendUnverified(cause, { userTurnKey, conversationId });
  }
}

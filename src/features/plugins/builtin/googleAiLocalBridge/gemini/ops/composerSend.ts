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
import {
  readVerifiedGeminiSentLines,
  USER_TEXT_ATTACHMENT_PREVIEW,
} from '@/features/timeline/userTextProof';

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
  noteGeminiTempChatRequested,
  wasGeminiTempChatRequested,
  readComposerDraft,
  readGeminiAttachmentChips,
  readGeminiConversationId,
  readGeminiMode,
  readGeminiUserTurns,
  readUserTurnKey,
} from '../pageReaders';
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

/** Confirm authored content only, including when Gemini has no native text wrapper. */
function isSentPrompt(turn: HTMLElement, wanted: string): boolean {
  const excluded = [
    USER_TEXT_ATTACHMENT_PREVIEW,
    'button',
    '[role="button"]',
    'mat-icon',
    'svg',
    'input',
    'textarea',
    '[aria-hidden="true"]',
    '.cdk-visually-hidden',
  ].join(', ');
  const isExcludedDescendant = (root: HTMLElement, el: Element | null): boolean => {
    for (let cur: Element | null = el; cur && cur !== root; cur = cur.parentElement) {
      if (cur.matches(excluded)) return true;
    }
    return false;
  };
  const readText = (root: HTMLElement) => {
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!isExcludedDescendant(root, node.parentElement)) text += node.textContent ?? '';
    }
    return text;
  };
  const lines = readVerifiedGeminiSentLines(turn);
  const text = normalizeForCompare(lines.length ? lines.map(readText).join(' ') : readText(turn));
  if (text === wanted) return true;
  // Some Gemini turns include the speaker label directly in the rendered text node/wrapper.
  const withoutSpeaker = text.replace(/^(?:你说|You said)\s*/, '');
  return withoutSpeaker !== text && withoutSpeaker === wanted;
}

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

  const field = await ctx.waitFor(
    () => {
      const found = findGeminiComposerField();
      return found && !isGeminiComposerSettling(found) ? found : null;
    },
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

  const baseline = new Set(readGeminiUserTurns().map((el, i) => readUserTurnKey(el, i)));
  const wanted = normalizeForCompare(params.text);
  const startId = readGeminiConversationId();
  // Temporary Chat was asked for but has turned off (e.g. while the page loaded): a send
  // now would be saved to history.
  if (
    (params.expect?.conversationId === GEMINI_TEMP_CONVERSATION_ID ||
      wasGeminiTempChatRequested()) &&
    isGeminiTempChatOffered()
  ) {
    ctx.fail('mode-unavailable', 'Gemini Temporary Chat turned off before the send.', {
      reason: 'temp-chat-unconfirmed',
    });
  }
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
  } catch (error) {
    takeBackPrompt();
    throw error;
  }

  ctx.click(button);
  ctx.endPageEvents();

  let userTurnKey: string | null = null;
  let firstOursAt: number | null = null;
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
        const ours = Boolean(newest && key && !baseline.has(key) && isSentPrompt(newest, wanted));
        if (ours) {
          if (firstOursAt === null) firstOursAt = ctx.now();
          if (
            userTurnKey === null ||
            (isSyntheticUserKey(userTurnKey) && !isSyntheticUserKey(key))
          ) {
            userTurnKey = key;
          }
        }
        const holds = ours && key === userTurnKey;
        const fresh = startId !== null || tempIntended || users.length === 1;
        if (!holds || !fresh) return null;
        if (conversationId) {
          return { left: false as const, userTurnKey: key, conversationId };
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
      ...(confirmed?.left ? { reason: 'conversation-changed' } : {}),
    });
  } catch (error) {
    const cause = error instanceof OpTermination || error instanceof OpFailure ? error.error : null;
    return sendUnverified(cause, { userTurnKey, conversationId });
  }
}

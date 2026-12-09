/**
 * `conversation.ready` (leased) for AI Studio: signed in, no paywall, and a
 * usable composer. A fresh music page shows only an empty state until its
 * title button is clicked, which mounts the composer.
 */
import type { ConversationReadyParams, ConversationReadyResult } from '@/features/bridge/protocol';

import { normalizeForCompare } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { hasGoogleLoginControl } from '../../shared/siteHelpers';
import {
  findAiStudioComposerField,
  findAiStudioMusicRevealButton,
  isAiStudioMusicPage,
  isAiStudioSignedIn,
  readAiStudioModel,
  readAiStudioPaymentGate,
  readAiStudioPromptId,
} from '../pageReaders';

const SHELL_TIMEOUT_MS = 30_000;
const REVEAL_TIMEOUT_MS = 5_000;

type Shell =
  | { readonly kind: 'login' }
  | { readonly kind: 'gate'; readonly text: string }
  | { readonly kind: 'reveal'; readonly button: HTMLElement }
  | { readonly kind: 'ready'; readonly field: HTMLTextAreaElement };

function lookShell(): Shell | null {
  const gate = readAiStudioPaymentGate();
  if (gate) return { kind: 'gate', text: gate };
  const field = findAiStudioComposerField();
  if (field && !field.disabled) return { kind: 'ready', field };
  const reveal = findAiStudioMusicRevealButton();
  if (reveal) return { kind: 'reveal', button: reveal };
  if (!isAiStudioSignedIn() && hasGoogleLoginControl()) return { kind: 'login' };
  return null;
}

export function failOnPaymentGate(ctx: SiteOpContext['ctx']): void {
  const gate = readAiStudioPaymentGate();
  if (gate) {
    ctx.fail('account-blocked', 'AI Studio asks for payment or an API key on this page.', {
      gate,
    });
  }
}

export async function runAiStudioConversationReady(
  { ctx }: SiteOpContext,
  params: ConversationReadyParams,
): Promise<ConversationReadyResult> {
  if (params.ensureMode && params.ensureMode !== 'chat') {
    return ctx.fail('mode-unavailable', `AI Studio has no ${params.ensureMode} mode.`);
  }
  if (params.tempChat) {
    return ctx.fail('mode-unavailable', 'AI Studio has no temporary chat.');
  }
  let shell = await ctx.waitFor(lookShell, {
    timeoutMs: budgetRemaining(ctx, SHELL_TIMEOUT_MS),
  });
  if (!shell) return ctx.fail('timeout', 'The AI Studio composer did not appear.');
  if (shell.kind === 'reveal') {
    ctx.click(shell.button);
    shell = await ctx.waitFor(
      () => {
        const next = lookShell();
        return next && next.kind !== 'reveal' ? next : null;
      },
      { timeoutMs: budgetRemaining(ctx, REVEAL_TIMEOUT_MS) },
    );
    if (!shell) return ctx.fail('selector-missing', 'The AI Studio music composer did not open.');
  }
  if (shell.kind === 'login') {
    return ctx.fail('login-required', 'AI Studio is not signed in on this tab.');
  }
  if (shell.kind === 'gate') {
    return ctx.fail('account-blocked', 'AI Studio asks for payment or an API key on this page.', {
      gate: shell.text,
    });
  }
  const conversationId = readAiStudioPromptId();
  const expected = params.expect?.conversationId;
  if (expected !== undefined && expected !== conversationId) {
    ctx.fail('unverified', 'The AI Studio tab shows another prompt.', {
      expected,
      actual: conversationId,
    });
  }
  const model = readAiStudioModel();
  return {
    url: location.href,
    conversationId,
    loggedIn: true,
    mode: 'chat',
    evidence: {
      title: normalizeForCompare(document.title),
      model: model?.id ?? null,
      music: isAiStudioMusicPage(),
      signedIn: isAiStudioSignedIn(),
    },
  };
}

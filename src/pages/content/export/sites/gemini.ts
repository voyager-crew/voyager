import { geminiAccountMutation } from '@/core/gemini/conversationIdentity';
import { isGeminiConversationRoute } from '@/core/gemini/conversationRoute';
import { hashString53 } from '@/core/utils/hash';
import { conversationAccount } from '@/features/conversation/scope';

import type { ExportPlatformAdapter } from '../adapter/platformAdapters';
import { createConversationCollector } from '../conversationCollector';
import { waitForDomValue } from '../domWait';
import type { ExportSite } from '../exportSite';
import { geminiFingerprintSelectors, geminiReadyUserSelectors } from '../geminiTurnReadiness';
import { createGeminiTurnSource } from './geminiTurnSource';

// The same /u/N route may reopen under another account. Keep the email and
// stable account hash out of the host's sessionStorage.
function accountTag(): string | null {
  const account = conversationAccount('gemini', document);
  return account ? hashString53(location.href + '|' + account) : null;
}

export const geminiHistoryAccount = {
  tag: accountTag,
  waitForTag: (signal: AbortSignal) =>
    waitForDomValue(accountTag, 15000, signal, {
      attributes: ['data-email', 'aria-label'],
      relevant: geminiAccountMutation,
    }),
};

/** Gemini keeps every loaded turn mounted, so the export reads the page in place. */
export function createGeminiExportSite(adapter: ExportPlatformAdapter): ExportSite {
  const page = createConversationCollector(adapter);
  return {
    id: adapter.site.id,
    label: adapter.site.label,
    entryPoints: {
      kind: 'gemini',
      isConversationPage: (_doc, url) =>
        isGeminiConversationRoute(url) ||
        /^\/(?:u\/\d+\/)?(?:notebook|share)\/[^/]+/.test(new URL(url).pathname),
      userSelectors: geminiReadyUserSelectors,
      assistantMessageIdFor: page.assistantMessageIdFor,
    },
    title: adapter.extractConversationTitle,
    turns: createGeminiTurnSource(page),
    page,
    history: {
      account: geminiHistoryAccount,
      userSelectors: geminiReadyUserSelectors,
      assistantSelectors: adapter.getAssistantSelectors,
      fingerprintSelectors: geminiFingerprintSelectors,
    },
  };
}

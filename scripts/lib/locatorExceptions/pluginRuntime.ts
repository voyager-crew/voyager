import type { LocatorLiteralException } from './types';

export const PLUGIN_RUNTIME_LITERAL_EXCEPTIONS: readonly LocatorLiteralException[] = [
  {
    file: 'src/features/plugins/builtin/googleAiLocalBridge/aistudio/pageReaders.ts',
    kind: 'protocol',
    values: { '.subtitle': 1 },
    reason:
      'The AI Studio bridge reads the native model card without Gemini-specific remote locators.',
  },
  {
    file: 'src/features/conversation/aistudio/page.ts',
    kind: 'protocol',
    values: { 'ms-prompt-box': 3 },
    reason:
      'The AI Studio reader finds its own composer inside ms-prompt-box. These native AI Studio tags coincide with Gemini profile keys but must not consume Gemini-specific remote locators.',
  },
  {
    file: 'src/features/plugins/builtin/googleAiLocalBridge/aistudio/settingsControls.ts',
    kind: 'protocol',
    values: { '.cdk-overlay-container': 1 },
    reason:
      'AI Studio run settings open Angular Material select overlays; reading their options is structural and must not consume Gemini model-picker locators.',
  },
  {
    file: 'src/features/plugins/builtin/googleAiLocalBridge/flow/ops/settingsSurface.ts',
    kind: 'protocol',
    values: {
      '.cdk-overlay-container': 4,
      '.cdk-overlay-pane': 1,
    },
    reason:
      'Flow uses its own Angular overlay hierarchy for ordered settings and nested dropdown discovery. These native structural selectors coincide with Gemini profiles but must not consume Gemini-specific remote locators.',
  },
  {
    file: 'src/features/plugins/builtin/googleAiLocalBridge/flow/ops/frameSlots.ts',
    kind: 'protocol',
    values: { '.cdk-overlay-pane': 3 },
    reason:
      "Flow's frame picker (Upload media, the asset list, Add to prompt) opens in its own Angular overlay pane. The native structural selector coincides with Gemini profiles but must not consume Gemini-specific remote locators.",
  },
  {
    file: 'src/core/chatgpt/actions.ts',
    kind: 'proof',
    values: {
      '[data-message-author-role]': 1,
    },
    reason:
      'ChatGPT action candidates must be original controls outside turns/dialogs and same-origin native nav/home links; fixed landmarks corroborate rather than choose the remote action. Additional button/role-button checks corroborate native actionable type before label/state proof.',
  },
  {
    file: 'src/core/chatgpt/composer.ts',
    kind: 'proof',
    values: {
      '[data-message-author-role]': 1,
      '[data-chatgpt-selection-message-id]': 1,
    },
    reason:
      'Repaired composer cannot be inside original dialog, turn or selection-message ownership; the selector is only a rejection boundary. Additional closest(form) preserves native unique submit/form association.',
  },
  {
    file: 'src/features/plugins/builtin/chatgptLocalBridge/challengeGuard.ts',
    kind: 'protocol',
    values: {
      '#prompt-textarea': 1,
    },
    reason:
      'Local Bridge independent challenge/health evidence deliberately recognizes the native ChatGPT shell when site data is broken; design §6 independent native health applies. Additional #prompt-textarea is part of the independent native healthy-shell witness.',
  },
  {
    file: 'src/core/chatgpt/replyContent.ts',
    kind: 'proof',
    values: {
      '[data-chatgpt-selection-message-id]': 1,
    },
    reason:
      'Readiness failure notices use packaged native assistant identity owners, then resolveChatgptReplyContent performs the guarded complete-content read before classifying an element.',
  },
  {
    file: 'src/features/plugins/manifest/validate.ts',
    kind: 'protocol',
    values: {
      '.label': 1,
    },
    reason: 'Validator diagnostic path ending .label/.title; not CSS or DOM query data.',
  },
  {
    file: 'src/features/plugins/runtime/semanticElements.ts',
    kind: 'protocol',
    values: {
      'code-block': 1,
    },
    reason:
      'code-block is compared only to route the packaged Gemini configuration into resolveGeminiCodeHosts. Actual remote winners always come from that guard; fixed admission routing, not raw selection.',
  },
];

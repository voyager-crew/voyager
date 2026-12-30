import type { SiteKnowledgeException } from '../siteKnowledgeTypes';

export const BACKGROUND_SITE_KNOWLEDGE_EXCEPTIONS: readonly SiteKnowledgeException[] = [
  {
    file: 'src/pages/background/backgroundSettings.ts',
    kind: 'platform-branch',
    values: {
      chatgpt: 1,
    },
    reason: 'ChatGPT highlights must not switch on the separate Gemini highlight setting.',
  },
  {
    file: 'src/pages/background/cloudSyncMessages.ts',
    kind: 'platform-branch',
    values: {
      gemini: 6,
    },
    reason:
      'Gemini highlight-change notices after upload/download and account scope for prompt merge requests.',
  },
  {
    file: 'src/pages/background/highlightMessages.ts',
    kind: 'platform-branch',
    values: {
      gemini: 3,
      chatgpt: 3,
    },
    reason:
      'Keep ChatGPT highlight requests and notices on ChatGPT pages, and select the Gemini scope fallback, tombstones and Drive sync.',
  },
  {
    file: 'src/pages/background/notificationSiteIcon.ts',
    kind: 'presentation',
    values: {
      gemini: 4,
      chatgpt: 3,
    },
    reason: 'native notification icons from bundled platform logos.',
  },
  {
    file: 'src/pages/background/researchPackOwner.ts',
    kind: 'platform-branch',
    values: {
      gemini: 1,
    },
    reason: 'native Gemini sender admission for research-pack capture.',
  },
  {
    file: 'src/pages/background/responseNotifications.ts',
    kind: 'platform-branch',
    values: {
      gemini: 2,
      chatgpt: 3,
    },
    reason: 'Completion labels, sender-site detection, and ChatGPT plugin-switch selection.',
  },
  {
    file: 'src/pages/background/runtimeMessageRouting.ts',
    kind: 'platform-branch',
    values: {
      gemini: 1,
    },
    reason: 'Sync requests without a platform keep the historical Gemini default.',
  },
];

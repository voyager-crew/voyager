import type { TrustMap } from './types';

/** Grok locator keys classified by trust tier. */
export const GROK_TRUST = {
  assistantTurn: { tier: 'A' },
  composer: { tier: 'A' },
  composerRoot: { tier: 'A' },
  scrollContainer: { tier: 'A' },
  sendButton: { tier: 'A' },
  sidebar: { tier: 'B' },
  thinkingBlock: { tier: 'A' },
  userTurn: { tier: 'A' },
} satisfies TrustMap;

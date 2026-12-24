/**
 * Trust classification of every locator key on every bundled site: online contract keys,
 * `selector-data` fragment keys and `site.json` selectors. Delivery (online, bundle copy,
 * legacy adapter, packaged) is computed from code by `__tests__/trust.test.ts`, which
 * also requires every key to be classified here.
 */
import { AISTUDIO_TRUST } from './aistudio';
import { CHATGPT_TRUST } from './chatgpt';
import { CLAUDE_TRUST } from './claude';
import { DEEPSEEK_TRUST } from './deepseek';
import { GEMINI_TRUST_1 } from './gemini1';
import { GEMINI_TRUST_2 } from './gemini2';
import { GROK_TRUST } from './grok';
import { KIMI_TRUST } from './kimi';
import type { TrustMap } from './types';

export type { TrustEntry, TrustMap, TrustTier } from './types';

/** Gemini's entries span two files; a key listed in both is a test failure. */
export const GEMINI_TRUST_PARTS: readonly TrustMap[] = [GEMINI_TRUST_1, GEMINI_TRUST_2];

/** Keyed by catalog site directory (`src/features/plugins/catalog/sites/<site>`). */
export const SITE_TRUST = {
  gemini: { ...GEMINI_TRUST_1, ...GEMINI_TRUST_2 },
  'gemini-enterprise': { assistantTurn: { tier: 'A' }, userTurn: { tier: 'A' } },
  aistudio: AISTUDIO_TRUST,
  chatgpt: CHATGPT_TRUST,
  claude: CLAUDE_TRUST,
  deepseek: DEEPSEEK_TRUST,
  kimi: KIMI_TRUST,
  grok: GROK_TRUST,
} satisfies Readonly<Record<string, TrustMap>>;

/**
 * Catalog sites with no `SITE_SELECTOR_CONTRACTS` entry: nothing on them is repaired through
 * `site.locators`, and their `site.json` selectors reach the page only through the resolved
 * adapter. Grok shipped without online locators; give it a contract (and remove it here) to
 * admit any.
 */
// Enterprise uses packaged turn selectors and has no online repair contract.
export const NO_ONLINE_LOCATORS: readonly string[] = ['grok', 'gemini-enterprise'];

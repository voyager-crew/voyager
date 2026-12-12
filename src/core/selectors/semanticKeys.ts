/**
 * The selector vocabulary shared by page reads and plugin adapters.
 * New keys also need publishing and presence metadata in
 * `features/plugins/sites/semanticKeys.ts`. Existing keys keep their meaning.
 */
export const SEMANTIC_SELECTOR_KEYS = [
  'userTurn',
  'assistantTurn',
  'thinkingBlock',
  'codeBlock',
  'composer',
  'sidebar',
  'sidePanel',
  'headerActions',
  'scrollContainer',
  'composerRoot',
  'sendButton',
] as const;

export type SemanticSelectorKey = (typeof SEMANTIC_SELECTOR_KEYS)[number];

const semanticKeys: ReadonlySet<string> = new Set(SEMANTIC_SELECTOR_KEYS);

export function isSemanticSelectorKey(key: string): key is SemanticSelectorKey {
  return semanticKeys.has(key);
}

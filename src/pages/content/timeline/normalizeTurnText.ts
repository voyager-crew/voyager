/** Accessibility prefixes injected by Gemini's DOM that should be stripped from previews effectively globally. */
// Anchored to the start, so it only strips leading invisible characters and can
// never split an emoji sequence in the label body.
const TURN_LABEL_PREFIXES =
  // oxlint-disable-next-line no-misleading-character-class
  /^[\u200B\u200C\u200D\u200E\u200F\uFEFF]*(?:you said|you wrote|user message|your prompt|you asked)[:\s]*/i;
export function normalizeTurnText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(TURN_LABEL_PREFIXES, '');
}

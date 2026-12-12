import { readGeminiPromptPreferences } from '@/core/gemini/promptSelectors';

/** Existing per-origin export overrides, also used on unknown hosts. */
export function readConfiguredExportUserSelector(allowAuto = true): string {
  const { override, auto } = readGeminiPromptPreferences();
  return override || (allowAuto ? auto : '');
}

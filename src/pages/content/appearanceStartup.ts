/** Gemini's chat and sidebar appearance are admitted at their original layout start point. */
import type { OfficialAdmissionController } from '@/features/plugins/runtime/officialAdmission';

export async function startGeminiChatAppearance(
  admission: OfficialAdmissionController,
  lifetime?: AbortSignal,
): Promise<void> {
  if (lifetime?.aborted) return;
  // Paragraph spacing shares the line-height plugin. Keep admission order stable.
  for (const feature of [
    'chatWidth',
    'chatFontSize',
    'chatLineHeight',
    'editInputWidth',
    'sidebarWidth',
    'sidebarAutoHide',
    'sidebarFullHide',
    'sidebarSwipe',
  ] as const) {
    admission.admit('gemini', feature);
  }
}

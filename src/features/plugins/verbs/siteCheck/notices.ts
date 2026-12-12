import { geminiPageNotices } from '@/core/gemini/historyObserverMarker';
import type { DiagnosticWarning } from '@/core/services/siteCheckDiagnostics';
import type { TranslationKey } from '@/utils/translations';

export type SiteCheckNotice = DiagnosticWarning | 'reload-tab' | 'open-chat';

/** The panel's translated text for each notice. */
export const NOTICE_KEYS: Readonly<Record<SiteCheckNotice, TranslationKey>> = {
  'times-unavailable': 'siteCheckNoTimes',
  'timestamp-write': 'siteCheckTimeWrite',
  'sidebar-fallback': 'siteCheckSidebarFallback',
  'model-pick': 'siteCheckModelPick',
  'feature-failure': 'siteCheckFeatureFailure',
  'export-failure': 'siteCheckExportFailure',
  'bridge-failure': 'siteCheckBridgeFailure',
  'plugin-targets': 'siteCheckPluginTargets',
  'reload-tab': 'siteCheckNoticeReload',
  'open-chat': 'siteCheckNoticeOpenChat',
};

/** The report's text: English, like the rest of the Markdown maintainers read. */
export const NOTICE_TEXT: Readonly<Record<SiteCheckNotice, string>> = {
  'times-unavailable': 'No message times are visible. Older messages may have no recorded time.',
  'timestamp-write': 'Voyager could not save message times for this chat.',
  'sidebar-fallback': 'Folders opened in a floating panel because the sidebar was unavailable.',
  'model-pick': 'Voyager could not apply the default model or thinking level.',
  'feature-failure': 'A running feature could not find part of the page it needs.',
  'export-failure': 'Voyager could not complete the last export of this chat.',
  'bridge-failure': 'Local Bridge could not verify the last operation on this page.',
  'plugin-targets': 'Some running plugins could not find their targets on this page.',
  'reload-tab':
    'Reload this Gemini tab (Ctrl+Shift+R, or Cmd+Shift+R on Mac), then run the site check again.',
  'open-chat': 'Open one of your chats, then run the site check.',
};

export const siteCheckNotices = geminiPageNotices;

export function isFailureNotice(notice: SiteCheckNotice): boolean {
  return (
    notice === 'timestamp-write' ||
    notice === 'feature-failure' ||
    notice === 'export-failure' ||
    notice === 'bridge-failure'
  );
}

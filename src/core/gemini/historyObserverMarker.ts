import { isGeminiConversationRoute } from './conversationRoute';
/**
 * Which copy of the MAIN-world history observer runs in this tab (#1113). The
 * observer marks `<html data-gv-history-observer="<schema>">` once it installs;
 * copies through 2.4.1 set no marker. A tab that outlived an extension update
 * keeps its old MAIN-world copy, because the update re-injects only isolated
 * content scripts, so the site check asks for a reload when this is not
 * `current`.
 *
 * Keep HISTORY_OBSERVER_SCHEMA equal to SCHEMA in
 * public/conversation-history-observer.js.
 */
export const HISTORY_OBSERVER_ATTR = 'data-gv-history-observer';
export const HISTORY_OBSERVER_SCHEMA = '3';

export type HistoryObserverState = 'current' | 'old' | 'absent';

export function readHistoryObserverState(doc: Document = document): HistoryObserverState {
  const value = doc.documentElement?.getAttribute(HISTORY_OBSERVER_ATTR) ?? null;
  if (value === null) return 'absent';
  return value === HISTORY_OBSERVER_SCHEMA ? 'current' : 'old';
}

type PageNotice = 'reload-tab' | 'open-chat';
function onConversationRoute(url: string): boolean {
  try {
    return isGeminiConversationRoute(url);
  } catch {
    return false;
  }
}

/** The notices `siteId`'s page needs right now, most urgent first; none off Gemini. */
export function geminiPageNotices(
  siteId: string | null,
  url: string,
  doc: Document,
  buildTarget: string | undefined = import.meta.env.VOYAGER_BUILD_TARGET,
): PageNotice[] {
  if (siteId !== 'gemini') return [];
  const notices: PageNotice[] = [];
  const observer = readHistoryObserverState(doc);
  if (observer === 'old' || (observer === 'absent' && buildTarget !== 'firefox')) {
    notices.push('reload-tab');
  }
  if (!onConversationRoute(url)) notices.push('open-chat');
  return notices;
}

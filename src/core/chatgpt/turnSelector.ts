import { getSiteSelectorView, pageSemanticSelector } from '@/core/selectors';

import { CHATGPT_ASSISTANT_TURN, CHATGPT_USER_BUBBLE, chatgptSite as site } from './siteData';

/** Current-thread bubbles keep their narrower baseline until a complete remote turn repair wins. */
export function chatgptTurnSelector(
  role: 'userTurn' | 'assistantTurn',
  doc: Document = document,
): string {
  const baseline = role === 'userTurn' ? CHATGPT_USER_BUBBLE : CHATGPT_ASSISTANT_TURN;
  if (!getSiteSelectorView('chatgpt').remoteKeys.has(role)) return baseline;
  const selector = pageSemanticSelector(site, role, doc);
  return selector && selector !== site.selectors[role] ? selector : baseline;
}

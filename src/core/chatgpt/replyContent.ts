import {
  getBundledSiteSelectorView,
  getSiteSelectorView,
  type SiteSelectorView,
} from '@/core/selectors';
import { preservesCompleteContent } from '@/core/selectors/contentIntegrity';

import { chatgptPageData } from './siteData';

const KEY = 'bridge.replyContent';

/** The bridge owns `reply`; no remote locator may substitute a fragment or another response. */
export function resolveChatgptReplyBody(
  reply: HTMLElement,
  view: SiteSelectorView = getSiteSelectorView('chatgpt'),
): HTMLElement {
  const bundle = getBundledSiteSelectorView('chatgpt');
  const read = (selected: SiteSelectorView) =>
    reply.querySelectorAll<HTMLElement>(selected.profiles[KEY].join(','));
  const native = read(bundle);
  // An online probe can repair a missing body only. Keep any complete bundled read.
  if (native.length > 0) return native.length === 1 ? native[0] : reply;
  if (!view.remoteKeys.has(KEY)) return reply;
  try {
    const candidates = read(view);
    if (candidates.length !== 1) return reply;
    const candidate = candidates[0];
    return preservesCompleteContent(candidate, reply, (node) =>
      node.matches(chatgptPageData.assistantHeading),
    )
      ? candidate
      : reply;
  } catch {
    return reply;
  }
}

/** Only rich extraction needs a heading-free DOM when the whole reply is the body. */
export function resolveChatgptReplyContent(
  reply: HTMLElement,
  view?: SiteSelectorView,
): HTMLElement {
  const body = resolveChatgptReplyBody(reply, view);
  if (body !== reply || !reply.querySelector(chatgptPageData.assistantHeading)) return body;
  const copy = reply.cloneNode(true);
  if (!(copy instanceof HTMLElement)) return reply;
  copy.querySelectorAll(chatgptPageData.assistantHeading).forEach((heading) => heading.remove());
  return copy;
}

/** Readiness notices must not reinterpret the repaired answer's own words as a page failure. */
export function touchesRepairedChatgptReplyContent(element: Element): boolean {
  const view = getSiteSelectorView('chatgpt');
  if (!view.remoteKeys.has(KEY)) return false;
  const owners = element.ownerDocument.querySelectorAll<HTMLElement>(
    '[data-chatgpt-selection-message-id], [data-chatgpt-search-unit-key$=":assistant"]',
  );
  for (const owner of owners) {
    if (!owner.contains(element) && !element.contains(owner)) continue;
    const content = resolveChatgptReplyBody(owner, view);
    // A fallback to the whole reply cannot distinguish a notice beside the text.
    if (content === owner) continue;
    if (content.contains(element) || element.contains(content)) return true;
  }
  return false;
}

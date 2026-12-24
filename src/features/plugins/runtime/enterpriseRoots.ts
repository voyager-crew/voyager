import { ENTERPRISE_HOST, ENTERPRISE_SITE, enterpriseEnabled } from '../sites/enterprise';
import type { SiteAdapter } from '../types';

export function isEnterpriseChat(doc: Document, adapter: SiteAdapter | null): boolean {
  return (
    enterpriseEnabled &&
    adapter?.id === ENTERPRISE_SITE &&
    doc.location?.origin === 'https://' + ENTERPRISE_HOST
  );
}

// Only traverse the chat app. Other widgets on this Cloud host stay untouched.
export function* enterpriseRoots(
  doc: Document,
  adapter: SiteAdapter | null,
): Generator<ShadowRoot> {
  if (!isEnterpriseChat(doc, adapter)) return;
  const pending = Array.from(doc.querySelectorAll('ucs-standalone-app'));
  for (const host of pending) {
    const root = host.shadowRoot;
    if (!root) continue;
    yield root;
    for (const child of root.querySelectorAll('*')) {
      if (child.shadowRoot) pending.push(child);
    }
  }
}

export function querySiteElements(doc: Document, adapter: SiteAdapter | null, selector: string) {
  if (!isEnterpriseChat(doc, adapter)) return doc.querySelectorAll(selector);
  const matches: Element[] = [];
  for (const root of enterpriseRoots(doc, adapter))
    matches.push(...root.querySelectorAll(selector));
  return matches;
}

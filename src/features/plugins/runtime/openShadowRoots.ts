import { matchesAnyPattern } from '../sites/matchPattern';
import type { SiteAdapter } from '../types';

export function* openShadowRoots(
  doc: Document,
  adapter: SiteAdapter | null,
): Generator<ShadowRoot> {
  if (!adapter?.openShadowHost || !matchesAnyPattern(doc.URL, adapter.matches)) return;
  const pending = Array.from(doc.querySelectorAll(adapter.openShadowHost));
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
  if (!adapter?.openShadowHost) return doc.querySelectorAll(selector);
  const matches: Element[] = [];
  for (const root of openShadowRoots(doc, adapter))
    matches.push(...root.querySelectorAll(selector));
  return matches;
}

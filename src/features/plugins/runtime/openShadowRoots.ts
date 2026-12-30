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

/** Queries, observation and cleanup must agree on which roots belong to this site. */
export function observeSiteRoots(
  doc: Document,
  adapter: SiteAdapter | null,
  observer: MutationObserver,
): WeakSet<Node> | undefined {
  const options = { childList: true, subtree: true };
  observer.disconnect();
  observer.observe(doc.body ?? doc.documentElement, options);
  if (!adapter?.openShadowHost) return;
  const roots = new WeakSet<Node>();
  for (const root of openShadowRoots(doc, adapter)) {
    roots.add(root);
    observer.observe(root, options);
  }
  return roots;
}

export function querySiteElements(
  doc: Document,
  adapter: SiteAdapter | null,
  selector: string,
  roots?: readonly ShadowRoot[],
) {
  if (!adapter?.openShadowHost) return doc.querySelectorAll(selector);
  const matches: Element[] = [];
  for (const root of roots ?? openShadowRoots(doc, adapter))
    matches.push(...root.querySelectorAll(selector));
  return matches;
}

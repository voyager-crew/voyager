import { packagedToolComposer } from '@/core/services/composer/siteInputData';
import type { SiteAdapter } from '@/features/plugins/types';

import { guardedChatgptSemanticSelector } from './chatgptSemantics';
import { guardedComposerSemanticSelector, isComposerSemanticKey } from './composerSemantics';
import { getSiteSelectorContract } from './contracts';
import { isSemanticSelectorKey } from './semanticKeys';
import { getSiteSelectorView } from './service';
import { guardedSiteStructureSelector, isSiteStructureKey } from './siteSemantics';
import { getPageSelectorSiteId } from './sites';
import type { SiteSelectorView } from './types';

/** ON freezes migrated reads; OFF retains the adapter values used before migration. */
export function pageSemanticSelector(
  adapter: Pick<SiteAdapter, 'id' | 'selectors'>,
  key: string,
  doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
): string | undefined {
  if (doc && isComposerSemanticKey(key)) {
    const tool = packagedToolComposer(adapter.id, doc);
    if (tool) return tool[key];
  }
  const contract = getSiteSelectorContract(adapter.id);
  // Existing catalog semantics outside this migration still belong to the resolved adapter.
  if (!contract || (isSemanticSelectorKey(key) && !contract.keys.includes(key)))
    return adapter.selectors[key];
  const view = getSiteSelectorView(adapter.id);
  // OFF must retain cached upload owners and other baseline semantic overrides.
  if (isSemanticSelectorKey(key) && view.semanticSource === 'adapter')
    return adapter.selectors[key];
  return doc ? pageSemanticSelectorInView(key, view, doc) : view.profiles[key]?.join(',');
}

/** The claim is frozen by the operation owner; DOM ownership is proved at each read. */
export function pageSemanticSelectorInView(
  key: string,
  view: SiteSelectorView,
  doc: Document,
): string | undefined {
  if (isComposerSemanticKey(key) && view.siteId !== 'gemini')
    return guardedComposerSemanticSelector(key, view, doc);
  if (isSiteStructureKey(view.siteId, key)) return guardedSiteStructureSelector(key, view, doc);
  return view.siteId === 'chatgpt'
    ? guardedChatgptSemanticSelector(key, view, doc)
    : view.profiles[key]?.join(',');
}

/** Only the caller's migrated fields change; custom adapters and unrelated theme/data stay intact. */
export function withPageSemanticSelectors(
  adapter: SiteAdapter,
  keys: readonly string[],
): SiteAdapter {
  if (!getSiteSelectorContract(adapter.id)) return adapter;
  let selectors: Record<string, string> | undefined;
  for (const key of keys) {
    const value = pageSemanticSelector(adapter, key);
    if (value === adapter.selectors[key]) continue;
    selectors ??= { ...adapter.selectors };
    if (value === undefined) delete selectors[key];
    else selectors[key] = value;
  }
  return selectors ? { ...adapter, selectors } : adapter;
}

/** Resolve frozen profiles per read, preserving baseline declarative placement-key overrides. */
export function withGuardedPageAdapter(
  adapter: SiteAdapter | null,
  doc: Document,
  purpose: 'native' | 'declarative' = 'native',
): SiteAdapter | null {
  if (!adapter || adapter.id === 'gemini' || getPageSelectorSiteId(doc) !== adapter.id)
    return adapter;
  const selectors: Record<string, string> = {};
  for (const key of Object.keys(adapter.selectors)) {
    Object.defineProperty(selectors, key, {
      enumerable: true,
      get: () =>
        // Declarative ops keep the pre-contract site override trust; native placement still uses Tier B.
        purpose === 'declarative' && (key === 'sidebar' || key === 'headerActions')
          ? adapter.selectors[key]
          : (pageSemanticSelector(adapter, key, doc) ?? ':not(*)'),
    });
  }
  return { ...adapter, selectors };
}

/** Only remote semantic operations need to re-prove ownership after mounting. */
export function hasPageSemanticFixes(
  adapter: SiteAdapter | null,
  keys: readonly string[],
  doc: Document,
): boolean {
  if (!adapter || adapter.id !== getPageSelectorSiteId(doc)) return false;
  const view = getSiteSelectorView(adapter.id);
  return keys.some((key) => view.remoteKeys.has(key));
}

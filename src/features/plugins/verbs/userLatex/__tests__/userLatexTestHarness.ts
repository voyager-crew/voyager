/** Shared setup for the userLatex primitive tests; each test file still owns its `vi.mock('katex')`. */
import { vi } from 'vitest';

import { _setUserLatexKatexLoaderForTest } from '@/pages/content/userLatex';

import type { PluginScope } from '../../../runtime/pluginScope';
import type { SiteAdapter } from '../../../types';
import type { PrimitiveContext } from '../../types';
import { type UserLatexParams, userLatexPrimitive } from '../index';

export const renderToString = vi.fn(
  (tex: string) => `<span class="katex"><span class="katex-html">${tex}</span></span>`,
);

export function activateUserLatex(
  into: PluginScope,
  adapter: SiteAdapter,
  params: UserLatexParams = {},
) {
  let counter: () => number = () => -1;
  const context: PrimitiveContext = {
    doc: document,
    adapter,
    pluginId: 'test.user-latex',
    settings: {},
    setTargetCounter: (count) => (counter = count),
  };
  void userLatexPrimitive.activate(into, params, context);
  return { count: () => counter() };
}

/** Run the debounced scan triggered by a line edit or another plugin releasing its claim. */
export const rescan = () => vi.advanceTimersByTimeAsync(300);

export const rendered = (element: Element) => element.querySelectorAll('.katex');

/** Holds KaTeX loading until the returned function is called. */
export function holdKatex(): () => void {
  let release!: () => void;
  const loaded = new Promise<typeof import('katex')>((resolve) => {
    release = () => resolve({ default: { renderToString } } as unknown as typeof import('katex'));
  });
  _setUserLatexKatexLoaderForTest(() => loaded);
  return () => release();
}

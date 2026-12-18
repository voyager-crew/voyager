/**
 * Gemini ops that need the composer's editor or controls see through Voyager's
 * input collapse, which hides them until the composer is expanded.
 */
import { findCollapsedGeminiComposer } from '@/core/gemini/composer/voyagerInputCollapse';

import type { OpContext } from '../../shared/opContext';

/** Input collapse re-collapses on blur, so a wait may expand again, but never without limit. */
const MAX_EXPANSIONS_PER_OP = 3;

type Probe<T> = () => T | null | undefined | false;

export interface ComposerExpander {
  /**
   * Wrap a `waitFor` probe so each look first expands a collapsed composer
   * through the guarded `ctx.click`. After the per-op cap a composer that stays
   * collapsed is left alone: the probe finds nothing and the wait fails as usual.
   */
  probe<T>(probe: Probe<T>): Probe<T>;
  /**
   * After an expansion, yield one task so the feature's deferred editor focus
   * lands before the op opens a menu (a later focus move can close it).
   */
  settle(): Promise<void>;
}

export function createComposerExpander(ctx: OpContext): ComposerExpander {
  let expansions = 0;
  let focusPending = false;
  return {
    probe: (probe) => () => {
      const collapsed = findCollapsedGeminiComposer();
      if (collapsed && expansions < MAX_EXPANSIONS_PER_OP) {
        expansions += 1;
        focusPending = true;
        ctx.click(collapsed);
      }
      return probe();
    },
    async settle() {
      if (!focusPending) return;
      focusPending = false;
      await ctx.sleep(0);
    },
  };
}

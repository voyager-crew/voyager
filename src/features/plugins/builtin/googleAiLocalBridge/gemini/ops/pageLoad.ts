import { type OpContext, budgetRemaining } from '../../shared/opContext';

const PAGE_LOAD_TIMEOUT_MS = 5_000;

/**
 * Chrome: Gemini shows working controls while the page is still loading, but drops a click
 * made before `load`. Wait for `document.readyState === 'complete'` for at most 5 s and a
 * quarter of the remaining budget, then go on either way.
 */
export async function waitForGeminiPageLoad(ctx: OpContext): Promise<void> {
  await ctx.waitFor(() => (document.readyState === 'complete' ? true : null), {
    timeoutMs: Math.min(
      PAGE_LOAD_TIMEOUT_MS,
      Math.floor(budgetRemaining(ctx, Number.POSITIVE_INFINITY) / 4),
    ),
    recheckMs: 200,
  });
}

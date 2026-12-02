/**
 * Tells Gemini's conversation export when a Deep Research report opens or
 * closes: while one is open, the report's Share & Export menu carries the
 * export and the floating toolbar steps aside.
 */
import { isDeepResearchReportOpen } from '@/core/gemini/deepResearch/reportSurface';

/** Calls `onChange` with the current state at once, then on each change. Returns the stop. */
export function watchDeepResearchReport(onChange: (open: boolean) => void): () => void {
  let open = isDeepResearchReportOpen();
  onChange(open);
  // One check per frame: Gemini streams replies as many small mutations.
  let frame: number | null = null;
  const check = () => {
    frame = null;
    const next = isDeepResearchReportOpen();
    if (next === open) return;
    open = next;
    onChange(open);
  };
  const observer = new MutationObserver(() => {
    if (frame === null) frame = window.requestAnimationFrame(check);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    if (frame !== null) window.cancelAnimationFrame(frame);
    frame = null;
  };
}

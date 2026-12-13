const COACHMARK_DELAY_MS = 1200;

export interface PostChangelogFlowOptions {
  hasOpenChangelog: () => boolean;
  startCoachmarks: () => void;
  schedule?: (callback: () => void, delayMs: number) => void;
}

/** Initialization and closing the changelog can both request the same coachmarks. */
export function createPostChangelogFlow({
  hasOpenChangelog,
  startCoachmarks,
  schedule = (callback, delayMs) => {
    window.setTimeout(callback, delayMs);
  },
}: PostChangelogFlowOptions): { start: () => void } {
  let scheduled = false;
  return {
    start() {
      if (scheduled || hasOpenChangelog()) return;
      scheduled = true;
      schedule(startCoachmarks, COACHMARK_DELAY_MS);
    },
  };
}

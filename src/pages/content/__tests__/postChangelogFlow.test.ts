import { expect, it, vi } from 'vitest';

import { createPostChangelogFlow } from '../postChangelogFlow';

it.each([true, false])('schedules coachmarks once after the changelog (open: %s)', (open) => {
  const schedule = vi.fn();
  const startCoachmarks = vi.fn();
  const flow = createPostChangelogFlow({ hasOpenChangelog: () => open, startCoachmarks, schedule });
  flow.start();
  if (open) expect(schedule).not.toHaveBeenCalled();
  open = false;
  flow.start();
  flow.start();
  expect(schedule).toHaveBeenCalledExactlyOnceWith(startCoachmarks, 1200);
});

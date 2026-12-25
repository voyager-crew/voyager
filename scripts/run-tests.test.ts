import { expect, it } from 'vitest';

import { isFullLocalRun } from './run-tests';

it('queues only a full run on a developer machine', () => {
  expect(isFullLocalRun([], {})).toBe(true);
  expect(isFullLocalRun(['src/core/utils/version.test.ts'], {})).toBe(false);
  // CI splits the suite over runners of its own.
  expect(isFullLocalRun(['--shard=1/4'], { CI: 'true' })).toBe(false);
  expect(isFullLocalRun([], { CI: 'true' })).toBe(false);
});

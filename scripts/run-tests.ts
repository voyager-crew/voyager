#!/usr/bin/env bun
/**
 * `bun run test`: Vitest, with full local runs queued behind one another.
 *
 * A full run fills every core and about 15 GB. Two at once, from two worktrees, each take about 1.7
 * times as long, and the slowdown fails tests that pass alone. A run of named files starts at once,
 * and CI runners are never shared. `bunx vitest run` skips the queue.
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

import { acquireDevBuildLock } from './dev-build-lock';

/** One queue for every checkout of this repository on the machine. */
const QUEUE = 'voyager-full-test-run';

/** Any argument may narrow the run (a file, `--project`, `-t`), so only a bare run is full. */
export function isFullLocalRun(args: readonly string[], env = process.env): boolean {
  return args.length === 0 && !env.CI;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const lock = isFullLocalRun(args)
    ? await acquireDevBuildLock(QUEUE, {
        onWait: (pid) =>
          console.log(`Waiting for the full test run in process ${pid} to finish...`),
      })
    : null;
  const vitest = spawn(
    'node',
    [resolve(import.meta.dirname, '../node_modules/vitest/vitest.mjs'), 'run', ...args],
    { stdio: 'inherit' },
  );
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => vitest.kill(signal));
  }
  const code = await new Promise<number>((done) => {
    vitest.on('error', (error) => {
      console.error(error.message);
      done(1);
    });
    vitest.on('exit', (status) => done(status ?? 1));
  });
  await lock?.release();
  process.exit(code);
}

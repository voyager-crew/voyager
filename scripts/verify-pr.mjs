#!/usr/bin/env node
/**
 * `bun run verify:pr`: every check a code PR needs, in order, stopping at the first failure.
 *
 * A step that passed is not repeated while nothing it could read has changed, so a run that failed
 * late or was interrupted continues where it stopped. Any edit, newly staged file, commit, install
 * or tool upgrade starts over. `bun run verify:pr --force` always runs everything.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Commands joined in one step hand ignored build output to each other, so they repeat together. */
export const STEPS = [
  ['format:check'],
  ['lint:check'],
  ['boundaries:check'],
  ['typecheck'],
  ['bench:check'],
  ['i18n:check'],
  ['filesize:check'],
  ['plugin:check'],
  ['selectors:check'],
  ['site-knowledge:check'],
  ['panel:check'],
  ['test'],
  ['build:all', 'bundle:check'],
  ['cli:build', 'docs:build'],
];

/** The content of every tracked and untracked file, read through a throwaway index. */
function worktreeHash(root, git) {
  const directory = mkdtempSync(join(tmpdir(), 'voyager-verify-'));
  try {
    const index = join(directory, 'index');
    const current = resolve(root, git('rev-parse', '--git-path', 'index'));
    // Starting from the real index lets Git reuse its hashes of unchanged files.
    if (existsSync(current)) copyFileSync(current, index);
    const env = { ...process.env, GIT_INDEX_FILE: index };
    execFileSync('git', ['add', '--all'], { cwd: root, env, stdio: 'ignore' });
    return execFileSync('git', ['write-tree'], { cwd: root, env, encoding: 'utf8' }).trim();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** When each installed package was last written. Tools also write caches here, in dot folders. */
function installedPackages(modules) {
  if (!existsSync(modules)) return [];
  const written = (name) => [name, statSync(join(modules, name)).mtimeMs];
  return readdirSync(modules)
    .filter((name) => !name.startsWith('.'))
    .flatMap((name) =>
      name.startsWith('@')
        ? readdirSync(join(modules, name)).map((child) => written(`${name}/${child}`))
        : [written(name)],
    );
}

/** Everything a step's result depends on. */
export function inputKey(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  return createHash('sha256')
    .update(
      JSON.stringify([
        worktreeHash(root, git),
        // Some checks list tracked files only, so staging a new file widens what they read.
        git('ls-files'),
        // Commits, tags and main: the boundary check and the catalog revision read history.
        git('rev-parse', 'HEAD'),
        git('for-each-ref', '--format=%(objectname) %(refname)', 'refs/tags', '**/main'),
        installedPackages(join(root, 'node_modules')),
        process.version,
        execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim(),
        Object.entries(process.env)
          .filter(([name]) => /^(?:VOYAGER_|VITE_|NODE_ENV$|CI$|__DEV__$)/.test(name))
          .sort(),
      ]),
    )
    .digest('hex');
}

/** Run the steps that have not passed for `key`; returns the name of the one that failed. */
export function runSteps({ steps, key, file, run, log = console.log }) {
  let passed = [];
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    if (saved.key === key) passed = saved.passed;
  } catch {
    // No earlier run, or an unreadable record: run everything.
  }
  for (const step of steps) {
    const name = step.join(' + ');
    if (passed.includes(name)) {
      log(`✓ ${name} already passed on these files`);
      continue;
    }
    log(`\n▶ ${name}`);
    if (!step.every(run)) return name;
    passed = [...passed, name];
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ key, passed }));
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const file = join(root, 'node_modules/.cache/verify-pr.json');
  if (process.argv.includes('--force')) rmSync(file, { force: true });
  const key = inputKey(root);
  const failed = runSteps({
    steps: STEPS,
    key,
    file,
    run: (script) =>
      spawnSync('bun', ['run', script], { cwd: root, stdio: 'inherit' }).status === 0,
  });
  if (failed) {
    console.error(`\n✗ ${failed} failed. The next run starts here unless a file changes.`);
    process.exit(1);
  }
  // A step that edits a tracked file, or an edit made meanwhile, leaves the result unproven.
  if (inputKey(root) !== key) {
    rmSync(file, { force: true });
    console.error('\n✗ Files changed while the checks ran. Run verify:pr again.');
    process.exit(1);
  }
  console.log('\n✓ verify:pr passed');
}

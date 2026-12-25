#!/usr/bin/env node
/**
 * `bun run test:changed`: the tests affected by changes since `main`.
 *
 * Vitest follows imports only, but tests also read files from disk: `public/*.js` (the page-world
 * scripts), stylesheets and locale files. A changed script selects the tests that name it. A
 * changed stylesheet or locale file selects the modules that read that kind of file, and through
 * their imports the tests that use them. Handing Vitest the stylesheet or locale file itself would
 * run the whole suite (`forceRerunTriggers` in vitest.config.ts); a config change still does.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, posix } from 'node:path';

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
// From the root, so every path Git prints is relative to it.
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
const SOURCE_ROOTS = ['src', 'scripts', 'packages', 'docs/.vitepress'];

const isStylesheet = (file) => /^(?:src|public)\/.*\.css$/.test(file);
const isLocale = (file) => file.startsWith('src/locales/');

/** Extension code runs in a browser: it gets a file's text from an import, never from the disk. */
const isShipped = (file) =>
  file.startsWith('src/') && !/__tests__|^src\/tests\//.test(file) && !TEST_FILE.test(file);

/** Lists directories, bundles or runs a command, so its source need not name the files it reads. */
const READS_IN_BULK =
  /readdir|globSync|execFile|execSync|spawnSync|from '(?:vite|esbuild)'|vite\.config|custom-vite/;

/** Whether an `import.meta.glob` pattern in `source` picks up the file. */
function globs(source, reader, file) {
  if (!source.includes('import.meta.glob')) return false;
  return [...source.matchAll(/'([^'\n]*\*[^'\n]*)'/g)].some(([, pattern]) => {
    const expression = posix
      .join(posix.dirname(reader), pattern)
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\/|\*/g, (wildcard) => (wildcard === '*' ? '[^/]*' : '(?:.*/)?'));
    return new RegExp(`^${expression}$`).test(file);
  });
}

/** Whether a module may read this stylesheet as text. Plain CSS imports are stubbed in tests. */
function readsStylesheet(source, reader, file) {
  if (globs(source, reader, file)) return true;
  if (isShipped(reader)) return source.includes(`${basename(file)}?raw`);
  return source.includes(basename(file)) || /\$\{[^}]*\}[^'"`\n]*\.css/.test(source);
}

function readsLocales(source, reader) {
  return isShipped(reader)
    ? /['"][^'"\n]*locales\/[^'"\n]*['"]/.test(source)
    : /locales\b|messages\.json/.test(source);
}

/**
 * Tracked files only: a new file is already in the changed list, and the lint tests create and
 * delete scratch files under `scripts/` while others run.
 */
const list = (dirs, pattern) =>
  git('ls-files', '-z', '--', ...dirs)
    .split('\0')
    .filter((file) => pattern.test(file) && existsSync(join(root, file)));

const read = (file) => readFileSync(join(root, file), 'utf8');

/** Test files that name any of the given changed `public/*.js` scripts. */
export function testsReadingPublicScripts(changed) {
  const scripts = changed
    .filter((file) => /^public\/[^/]+\.js$/.test(file))
    .map((file) => basename(file));
  if (scripts.length === 0) return [];
  return list(['src', 'scripts'], TEST_FILE).filter((file) => {
    const source = read(file);
    return scripts.some((name) => source.includes(name));
  });
}

/** The files to hand to `vitest related` for a set of changed files. */
export function relatedSources(changed) {
  const stylesheets = changed.filter(isStylesheet);
  const locales = changed.some(isLocale);
  const readers =
    stylesheets.length === 0 && !locales
      ? []
      : list(SOURCE_ROOTS, /\.[cm]?[jt]sx?$/).filter((reader) => {
          const source = read(reader);
          return (
            (!isShipped(reader) && READS_IN_BULK.test(source)) ||
            (locales && readsLocales(source, reader)) ||
            stylesheets.some((file) => readsStylesheet(source, reader, file))
          );
        });
  return [
    ...new Set([
      ...changed.filter((file) => !isStylesheet(file) && !isLocale(file)),
      ...testsReadingPublicScripts(changed),
      ...readers,
    ]),
  ];
}

/** Windows refuses a longer command line; the margin leaves room for the launchers' own paths. */
const MAX_ARGUMENTS = 30_000;

/** The Vitest arguments for these files, or a full run when there are too many to name. */
export function vitestArguments(related) {
  const length = related.reduce((total, file) => total + file.length + 1, 0);
  return length > MAX_ARGUMENTS ? ['run'] : ['related', '--run', ...related];
}

if (process.argv[1] && basename(process.argv[1]) === 'test-changed.mjs') {
  // From the merge base, so commits that reached main later do not count as changes here.
  const base = git('merge-base', 'main', 'HEAD').trim();
  const changed = [
    // A renamed file counts under both names: a test may still read the old one.
    ...git('diff', '--name-only', '--no-renames', base).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean);
  const related = relatedSources(changed);
  if (related.length === 0) {
    console.log('No changes since main.');
    process.exit(0);
  }
  const { status } = spawnSync('bunx', ['vitest', ...vitestArguments(related)], {
    cwd: root,
    stdio: 'inherit',
  });
  process.exit(status ?? 1);
}

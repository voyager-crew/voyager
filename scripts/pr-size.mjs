import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Only paths dedicated to tests qualify. A move into tests must still
// account for changes to the original production file.
function testFile(path) {
  return /(?:^|\/)(?:__tests__|__fixtures__|__snapshots__|tests?)\/|\.(?:spec|test|fixtures?)\.[cm]?[jt]sx?$|\.snap$/.test(
    path,
  );
}

/** Git -z quotes nothing. A rename has an empty path followed by two NUL-terminated paths. */
export function parseNumstat(output) {
  let files = 0;
  let testLines = 0;
  let otherLines = 0;
  const records = output.split('\0');
  if (records.pop() !== '') throw new Error('Incomplete git numstat');
  for (let index = 0; index < records.length; index++) {
    const match = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(records[index]);
    if (!match) throw new Error('Invalid git numstat');
    const [, added, deleted, path] = match;
    const paths = path ? [path] : [records[++index], records[++index]];
    if (paths.some((name) => !name)) throw new Error('Incomplete rename');
    files++;
    // Binary paths count as files, with no textual changes.
    if (added === '-' && deleted === '-') continue;
    const lines = Number(added) + Number(deleted);
    if (!Number.isSafeInteger(lines)) throw new Error('Invalid line count');
    if (paths.every(testFile)) testLines += lines;
    else otherLines += lines;
  }
  return { files, testLines, otherLines, reviewLines: otherLines || testLines };
}

export function measurePr(base = 'main', head = 'HEAD', cwd = process.cwd()) {
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const commit = (ref) =>
    git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
  const range = commit(base) + '...' + commit(head);
  return parseNumstat(
    git(
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--find-renames',
      '--ignore-all-space',
      '--ignore-blank-lines',
      '--numstat',
      '-z',
      range,
      '--',
    ),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [base, head] = process.argv.slice(2);
  const { files, testLines, otherLines, reviewLines } = measurePr(base, head);
  const report = [
    '### PR size',
    '',
    '| Files | Non-test lines | Test lines | Lines for label |',
    '| ---: | ---: | ---: | ---: |',
    `| ${files} | ${otherLines} | ${testLines} | ${reviewLines} |`,
    '',
    'Whitespace and blank lines are ignored. Test lines count toward the label only on test-only changes. Intake uses GitHub’s raw counts.',
    '',
  ].join('\n');
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `lines=${reviewLines}\n`);
}

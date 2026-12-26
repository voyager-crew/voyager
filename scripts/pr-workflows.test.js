import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { measurePr, parseNumstat } from './pr-size.mjs';

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const gate = readFileSync('.github/workflows/pr-gate.yml', 'utf8');
const script = ci
  .slice(ci.indexOf('  pr-size:'))
  .match(/^          script: \|\n((?:            .*\n|\n)+)/m)[1];
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const labelPullRequest = new AsyncFunction('github', 'context', 'core', 'process', script);

describe('PR diff measurement', () => {
  it('counts test-only diffs, binary files and renames with unusual filenames', () => {
    const tests = '3\t4\t\0src/a.test.ts\0src/__tests__/with\ttab\nand newline.ts\0';
    expect(parseNumstat(tests + '-\t-\tpicture.png\0')).toEqual({
      files: 2,
      testLines: 7,
      otherLines: 0,
      reviewLines: 7,
    });
    expect(parseNumstat(tests + '2\t0\t\0src/ui.ts\0tests/ui.ts\0').reviewLines).toBe(2);
    expect(() => parseNumstat('1\t0\t\0src/old.ts\0')).toThrow('Incomplete rename');
  });

  it('measures past 100 paths against the merge base and separates tests', () => {
    const dir = mkdtempSync(join(tmpdir(), 'voyager-pr-size-'));
    const git = (...args) => {
      const r = spawnSync(
        'git',
        [
          '-c',
          'user.email=test@example.org',
          '-c',
          'user.name=Test',
          '-c',
          'commit.gpgsign=false',
          '-c',
          'core.hooksPath=/dev/null',
          ...args,
        ],
        {
          cwd: dir,
          encoding: 'utf8',
          env: {
            ...process.env,
            GIT_DIR: undefined,
            GIT_WORK_TREE: undefined,
            GIT_INDEX_FILE: undefined,
          },
        },
      );
      if (r.status !== 0) throw new Error(r.stderr);
    };
    try {
      git('init', '-q', '-b', 'base');
      writeFileSync(join(dir, 'format.ts'), 'const x = 1;\n');
      git('add', '.');
      git('commit', '-qm', 'shared');
      git('switch', '-qc', 'topic');
      for (let i = 0; i < 108; i++) writeFileSync(join(dir, i + '.ts'), i + '\n');
      writeFileSync(join(dir, 'z.test.ts'), 'line\n'.repeat(500));
      writeFileSync(join(dir, 'format.ts'), 'const x=1;\n');
      git('add', '.');
      git('commit', '-qm', 'change');
      git('switch', '-q', 'base');
      writeFileSync(join(dir, 'unrelated.ts'), 'elsewhere\n');
      git('add', '.');
      git('commit', '-qm', 'base only');
      expect(measurePr('base', 'topic', dir)).toMatchObject({
        otherLines: 108,
        testLines: 500,
        reviewLines: 108,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('PR size labels', () => {
  function setup(changes, names, liveHead = 'head') {
    const labels = new Set(names);
    const events = [];
    const ref = { number: 957, head: { sha: 'head' }, base: { sha: 'base' } };
    const github = {
      paginate: async (fetch) => (await fetch()).data,
      rest: {
        pulls: { get: async () => ({ data: { ...ref, head: { sha: liveHead }, state: 'open' } }) },
        issues: {
          listLabelsOnIssue: async () => ({ data: [...labels].map((name) => ({ name })) }),
          removeLabel: async ({ name }) => {
            labels.delete(name);
            events.push(['removed', name]);
          },
          addLabels: async ({ labels: added }) => {
            for (const name of added) {
              labels.add(name);
              events.push(['added', name]);
            }
          },
        },
      },
    };
    const context = {
      repo: { owner: 'Nagi-ovo', repo: 'voyager' },
      payload: { pull_request: ref },
    };
    return {
      labels,
      events,
      run: () =>
        labelPullRequest(
          github,
          context,
          { info: vi.fn() },
          { env: { REVIEW_LINES: String(changes) } },
        ),
    };
  }

  it.each([
    [49, 'size/S'],
    [50, 'size/M'],
    [200, 'size/L'],
    [500, 'size/XL'],
  ])(
    'leaves an unchanged %s-line size label untouched across repeated runs',
    async (changes, label) => {
      const state = setup(changes, ['intake-approved', label]);
      await state.run();
      await state.run();
      expect(state.events).toEqual([]);
      expect([...state.labels]).toEqual(['intake-approved', label]);
    },
  );

  it('never relabels a newer head or silently accepts a missing measurement', async () => {
    const old = setup(500, ['size/S'], 'updated');
    await old.run();
    expect(old.events).toEqual([]);
    const missing = setup('', ['size/L']);
    await expect(missing.run()).rejects.toThrow('review line count');
    expect(missing.events).toEqual([]);
  });

  it('replaces a changed size once and preserves unrelated labels', async () => {
    const state = setup(500, ['intake-approved', 'size/L']);
    await state.run();
    await state.run();
    expect(state.events).toEqual([
      ['removed', 'size/L'],
      ['added', 'size/XL'],
    ]);
    expect([...state.labels]).toEqual(['intake-approved', 'size/XL']);
  });

  it('removes stale sizes without removing or readding the correct size', async () => {
    const state = setup(500, ['size/M', 'size/XL', 'intake-approved']);
    await state.run();
    expect(state.events).toEqual([['removed', 'size/M']]);
    expect([...state.labels]).toEqual(['size/XL', 'intake-approved']);
  });
});

describe('PR intake job routing', () => {
  const [, inline, block] = gate.match(/^    if: (.+)\n((?:      .*\n)*)/m);
  // This condition uses only equality and boolean operators shared with JavaScript.
  const shouldRun = new Function('github', `return (${inline === '>-' ? block : inline});`);

  it.each([
    ['opened', {}, true],
    ['synchronize', {}, true],
    ['reopened', {}, true],
    ['edited', { body: { from: 'old description' } }, false],
    ['edited', { title: { from: 'old title' } }, true],
    ['edited', { base: { ref: { from: 'main' } } }, true],
    ['edited', { body: { from: '' }, title: { from: 'old title' } }, true],
  ])('routes %s with %j to %s', (action, changes, expected) => {
    expect(shouldRun({ repository: 'voyager-crew/voyager', event: { action, changes } })).toBe(
      expected,
    );
  });

  it('does not run the intake policy in another repository', () => {
    expect(shouldRun({ repository: 'someone/voyager', event: { action: 'opened' } })).toBe(false);
  });
});

describe('PR intake labels', () => {
  const body = gate.match(/^          script: \|\n((?:            .*\n|\n)+)/m)[1];
  const run = new AsyncFunction('github', 'context', 'core', body);
  const repo = { owner: 'voyager-crew', repo: 'voyager' };
  const pr = {
    number: 1166,
    state: 'open',
    title: 'feat(gemini): hide a selection popup',
    user: { login: 'contributor', id: 1 },
    changed_files: 27,
    additions: 418,
    deletions: 2,
  };

  async function check(action, initial) {
    const labels = new Set(initial);
    const update = vi.fn();
    const comment = vi.fn();
    const github = {
      paginate: async (fetch) => (await fetch()).data,
      rest: {
        pulls: { get: async () => ({ data: pr }), update },
        repos: {
          getContent: async () => ({ data: { content: '' } }),
        },
        issues: {
          listLabelsOnIssue: async () => ({ data: [...labels].map((name) => ({ name })) }),
          addLabels: async ({ labels: added }) => added.forEach((name) => labels.add(name)),
          removeLabel: async ({ name, issue_number }) => {
            expect(issue_number).toBe(pr.number);
            labels.delete(name);
          },
          listComments: async () => ({ data: [] }),
          createComment: comment,
        },
      },
    };
    const payload = {
      action,
      sender: pr.user,
      pull_request: pr,
      repository: { default_branch: 'main' },
    };
    await run(github, { repo, payload }, { info: vi.fn() });
    return { labels: [...labels], update, comment };
  }

  it('keeps a feature with a maintainer override open after a push', async () => {
    const state = await check('synchronize', ['maintainer-approved']);
    expect(state.labels).toEqual(['maintainer-approved', 'intake-approved']);
    expect(state.update).not.toHaveBeenCalled();
    expect(state.comment).not.toHaveBeenCalled();
  });

  it.each([
    ['edited', ['intake-approved']],
    ['reopened', ['intake-approved', 'maintainer-approved']],
  ])('removes stale approvals before closing an ineligible %s PR', async (action, stale) => {
    const state = await check(action, [...stale, 'size/L']);
    expect(state.labels).toEqual(['size/L']);
    expect(state.comment).toHaveBeenCalledOnce();
    expect(state.update).toHaveBeenCalledWith({ ...repo, pull_number: pr.number, state: 'closed' });
  });
});

describe('commit message lint', () => {
  function runHook(message) {
    const dir = mkdtempSync(join(tmpdir(), 'voyager-commit-msg-'));
    try {
      const file = join(dir, 'COMMIT_EDITMSG');
      writeFileSync(file, message);
      // Windows cannot spawn a shebang script directly. Git for Windows supplies Bash.
      const result =
        process.platform === 'win32'
          ? spawnSync('git', [
              '-c',
              'core.hooksPath=.githooks',
              'hook',
              'run',
              'commit-msg',
              '--',
              file,
            ])
          : spawnSync('.githooks/commit-msg', [file]);
      if (result.error) throw result.error;
      return result.status;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('accepts a house-style commit with a linked issue and attribution footer', () => {
    const message = [
      'fix(timeline): keep jumps stable on chatgpt',
      '',
      'The prose may run long: a colon here is not a footer.',
      '',
      'Fixes #1136',
      '',
      'Co-Authored-By: Claude <noreply@anthropic.com>',
      '',
    ].join('\n');
    expect(runHook(message)).toBe(0);
  });

  it.each([
    'Update stuff\n',
    'fix(Timeline): capitalised scope\n',
    'feature(timeline): unknown type\n',
    `fix(timeline): ${'x'.repeat(90)}\n`,
  ])('rejects %j', (message) => {
    expect(runHook(message)).toBe(1);
  });

  it('rechecks the PR title when it is edited, since it becomes the squash header', () => {
    const workflow = readFileSync('.github/workflows/pr-title.yml', 'utf8');
    expect(workflow).toMatch(/types: \[[^\]]*\bedited\b[^\]]*\]/);
    expect(workflow).toContain('commitlint');
  });
});

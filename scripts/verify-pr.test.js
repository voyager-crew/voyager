import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { STEPS, inputKey, runSteps } from './verify-pr.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'voyager-verify-test-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

function initRepository() {
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  git('config', 'core.hooksPath', '/dev/null');
  git('config', 'commit.gpgsign', 'false');
}

describe('verify:pr', () => {
  it('names only scripts that exist', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(STEPS.flat().filter((name) => !scripts[name])).toEqual([]);
  });

  it('continues at the failed step and starts over when the files change', () => {
    const file = join(root, 'cache/verify.json');
    const steps = [['lint'], ['build', 'size'], ['docs']];
    let broken = 'size';
    const verify = (key) => {
      const ran = [];
      const run = (script) => {
        ran.push(script);
        return script !== broken;
      };
      return { failed: runSteps({ steps, key, file, run, log: () => {} }), ran };
    };

    expect(verify('a')).toEqual({ failed: 'build + size', ran: ['lint', 'build', 'size'] });
    broken = '';
    expect(verify('a')).toEqual({ failed: null, ran: ['build', 'size', 'docs'] });
    expect(verify('a')).toEqual({ failed: null, ran: [] });
    expect(verify('b').ran).toEqual(['lint', 'build', 'size', 'docs']);
    writeFileSync(file, 'not json');
    expect(verify('b').ran).toHaveLength(4);
  });

  it('changes the key for an edit, an untracked file, staging it and a commit, and leaves the index alone', () => {
    initRepository();
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'src/a.ts'), '1');
    git('add', '.');
    git('commit', '-qm', 'first');
    const keys = [inputKey(root)];
    expect(inputKey(root)).toBe(keys[0]);

    // Another length: Git can miss a same-size edit made in the instant the file was staged.
    writeFileSync(join(root, 'src/a.ts'), 'edited');
    keys.push(inputKey(root));
    writeFileSync(join(root, 'src/new.ts'), '3');
    keys.push(inputKey(root));
    expect(git('status', '--short')).toBe(' M src/a.ts\n?? src/new.ts\n');
    git('add', '.');
    keys.push(inputKey(root));
    git('commit', '-qm', 'second');
    keys.push(inputKey(root));
    expect(new Set(keys).size).toBe(5);
  });

  it('changes the key for an install but not for a cache a tool leaves in node_modules', () => {
    initRepository();
    git('commit', '-qm', 'first', '--allow-empty');
    writeFileSync(join(root, '.gitignore'), 'node_modules\n');
    mkdirSync(join(root, 'node_modules/@scope/a'), { recursive: true });
    const key = inputKey(root);

    mkdirSync(join(root, 'node_modules/.cache'));
    expect(inputKey(root)).toBe(key);
    mkdirSync(join(root, 'node_modules/@scope/b'));
    expect(inputKey(root)).not.toBe(key);
  });
});

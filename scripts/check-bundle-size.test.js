// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { checkBudget, measureBundle } from './check-bundle-size.mjs';

const loader = 'assets/index-loader-Ab_C-1.js';
const manifest = {
  background: { service_worker: 'worker.js' },
  content_scripts: [{ js: [loader, 'extra.js'], css: ['site.css'] }, { js: [loader] }],
};

function fixture(overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'voyager-size-'));
  const files = {
    'manifest.json': JSON.stringify(manifest),
    [loader]: 'import(/* @vite-ignore */ chrome.runtime.getURL("assets/app.js"))',
    'site.css': 'body { color: blue }',
    'extra.js': 'import "./assets/common.js"',
    'assets/app.js': 'export * from "./common.js"; import("./lazy.js")',
    'assets/common.js': 'import "../extra.js"; export const glyph = "图"',
    'assets/lazy.js': 'const payload = "late"',
    'worker.js': 'import "./assets/common.js"',
    ...overrides,
  };
  mkdirSync(join(dir, 'assets'));
  for (const [name, source] of Object.entries(files)) writeFileSync(join(dir, name), source);
  const size = (...names) => names.reduce((n, name) => n + Buffer.byteLength(files[name]), 0);
  dirs.push(dir);
  return { dir, size, total: size(...Object.keys(files)) };
}

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('production extension size', () => {
  it('follows CRXJS, static imports and re-exports once per graph and keeps lazy bytes in package totals', async () => {
    const { dir, size, total } = fixture();
    const actual = await measureBundle(dir);
    expect(actual.content).toBe(
      size(loader, 'assets/app.js', 'extra.js', 'site.css', 'assets/common.js'),
    );
    expect(actual.background).toBe(size('worker.js', 'assets/common.js', 'extra.js'));
    expect(actual.unpacked).toBe(total);
    expect(actual.zip).toBeGreaterThan(0);
    expect(await measureBundle(dir)).toEqual(actual);
  });

  it('counts script-array backgrounds, including inline Safari output', async () => {
    const { dir, size } = fixture({
      'manifest.json': JSON.stringify({
        ...manifest,
        background: { scripts: ['worker.js', 'inline.js'] },
      }),
      'inline.js': 'console.log("inline")',
    });
    expect((await measureBundle(dir)).background).toBe(
      size('worker.js', 'assets/common.js', 'extra.js', 'inline.js'),
    );
  });

  it.each([
    [loader, 'import(chrome.runtime.getURL(unknown))', /Unknown content loader/],
    ['worker.js', 'import "../../outside.js"', /Missing bundle file/],
    ['extra.js', 'import "external"', /Unresolved import/],
    ['assets/app.js', 'export {', /Cannot parse/],
    [
      'manifest.json',
      JSON.stringify({ ...manifest, content_scripts: [{ js: ['extra.js'] }] }),
      /Missing content loader/,
    ],
  ])('rejects unmeasurable input in %s', async (name, source, message) => {
    await expect(measureBundle(fixture({ [name]: source }).dir)).rejects.toThrow(message);
  });

  it('rejects symlinks instead of reading files outside the build', async () => {
    const { dir } = fixture();
    symlinkSync(dir, join(dir, 'cycle'), 'dir');
    await expect(measureBundle(dir)).rejects.toThrow(/Unexpected bundle entry/);
  });

  it('accepts equality, reports a single byte over budget and rejects absent or invalid limits', () => {
    const actual = { content: 12, zip: 20 };
    expect(checkBudget('edge', actual, actual).passed).toBe(true);
    const over = checkBudget('edge', actual, { content: 11, zip: 100 });
    expect(over.passed).toBe(false);
    expect(over.report).toContain('| content | 12 | 11 | -1 |');
    for (const cap of [undefined, -1, 1.5, '12']) {
      expect(() => checkBudget('edge', actual, { content: cap, zip: 20 })).toThrow('edge.content');
    }
  });
});

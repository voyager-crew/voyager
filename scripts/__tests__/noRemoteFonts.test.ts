import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const REMOTE_FONT_HOSTS = /fonts\.(?:googleapis|gstatic)\.com/;

function shippedFiles(): string[] {
  return execFileSync(
    'git',
    ['ls-files', '-z', '--', 'src', 'public', '*.html', 'manifest*.json'],
    {
      cwd: ROOT,
      encoding: 'utf8',
    },
  )
    .split('\0')
    .filter(
      (file) =>
        file && (file.startsWith('src/') || file.startsWith('public/') || !file.includes('/')),
    );
}

describe('bundled fonts', () => {
  it('ships no remote Google Fonts URL', () => {
    const offenders = shippedFiles().filter((file) => {
      let bytes: Buffer;
      try {
        bytes = readFileSync(path.join(ROOT, file));
      } catch {
        return false;
      }
      // Binary assets such as the bundled .ttf are skipped.
      if (bytes.subarray(0, 8000).includes(0)) return false;
      return REMOTE_FONT_HOSTS.test(bytes.toString('utf8'));
    });
    expect(
      offenders,
      `Load fonts from the bundled public/fonts/ assets (material-symbols-outlined.css and .ttf), not a remote Google Fonts URL: ${offenders.join(', ')}`,
    ).toEqual([]);
  });
});

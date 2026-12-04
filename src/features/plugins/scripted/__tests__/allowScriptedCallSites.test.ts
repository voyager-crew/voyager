/**
 * Pins every production caller that asks the local gate to admit a scripted
 * plugin. Each one is a path the user starts on their own plugin; adding one
 * widens who can run scripted code, so it is reviewed here rather than by
 * reading prose.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const TEST = /(?:^|\/)__tests__\/|\.(?:test|spec)\.[cm]?[jt]sx?$/;

/** The reviewed, user-initiated paths that pass `allowScripted: true`. */
const ALLOWED_CALL_SITES = [
  // A plugin reply in the user's Create chat, classified before install.
  'src/features/plugins/local/creation/replyBlock.ts',
  // The user imports plugin files or pasted JSON.
  'src/features/plugins/local/localPluginImport.ts',
  // The user checks a pasted plugin reply before installing it.
  'src/features/plugins/local/pluginReply.ts',
  // Re-reads plugins the user already installed, for the scripted runtime.
  'src/features/plugins/scripted/state.ts',
  // Create mode re-checks the user's installed creations on the page.
  'src/pages/content/createMode/creationRequests.ts',
  // The popup lists the user's installed local plugins.
  'src/pages/popup/hooks/useLocalPlugins.ts',
];

/** Catalog, CLI and packaged paths; a scripted plugin must never arrive through them. */
const FORBIDDEN_PATHS = [
  'scripts/lib/pluginCheck.ts',
  'scripts/lib/buildPluginCatalog.ts',
  'scripts/build-plugin-catalog.ts',
  'src/features/plugins/remote/',
  'src/features/plugins/sources/',
  'packages/create-voyager-plugin/',
];

function sourceFiles(): string[] {
  return execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      'src',
      'packages',
      'scripts',
    ],
    { cwd: ROOT, encoding: 'utf8' },
  )
    .split('\0')
    .filter((file) => SOURCE.test(file) && !file.includes('/dist/'));
}

function read(file: string): string {
  try {
    return readFileSync(path.join(ROOT, file), 'utf8');
  } catch {
    // Deleted in the working tree but still tracked.
    return '';
  }
}

describe('allowScripted call sites', () => {
  const files = sourceFiles();

  it('match the reviewed allowlist', () => {
    const callers = files
      .filter((file) => !TEST.test(file) && /\ballowScripted\s*:\s*true\b/.test(read(file)))
      .sort();
    expect(
      callers,
      "Adding or removing a scripted path needs the owner's approval; update ALLOWED_CALL_SITES in the same change.",
    ).toEqual([...ALLOWED_CALL_SITES].sort());
  });

  it('never appear in catalog, CLI or packaged sources', () => {
    const offenders = files.filter(
      (file) =>
        FORBIDDEN_PATHS.some((prefix) => file === prefix || file.startsWith(prefix)) &&
        read(file).includes('allowScripted'),
    );
    expect(
      offenders,
      "Catalog, CLI and packaged plugins stay declarative; a scripted path needs the owner's approval.",
    ).toEqual([]);
  });
});

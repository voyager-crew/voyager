/**
 * A legacy switch binding gates its official plugin id only. A local plugin that
 * calls the same primitive follows its own `gvPluginsState` entry, so primitive
 * code takes resolved settings and never reads the official switch itself;
 * otherwise "turn off the official one, turn on mine" could never work.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const verbsDir = dirname(fileURLToPath(import.meta.url));

/** The modules that read or resolve an official plugin's legacy on/off switch. */
const SWITCH_MODULES =
  /storage\/(legacyEnableBindingTable|legacySettingBindings|effectivePluginView)['"]/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('verbs/** and the legacy switch bindings', () => {
  it('no primitive source imports a legacy switch module', () => {
    const offenders = sourceFiles(verbsDir)
      .filter((path) => SWITCH_MODULES.test(readFileSync(path, 'utf8')))
      .map((path) => relative(verbsDir, path));
    expect(offenders).toEqual([]);
  });

  it('the pattern catches a direct import', () => {
    expect(SWITCH_MODULES.test(`import { x } from '../../storage/legacySettingBindings';`)).toBe(
      true,
    );
    expect(SWITCH_MODULES.test(`import { x } from '@/features/plugins/storage/pluginState';`)).toBe(
      false,
    );
  });
});

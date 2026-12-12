import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { checkBoundaries } from '../check-boundaries';
import { initializationCycles, reverseImports } from '../lib/layerBoundaries';

const core = 'src/core/services/reader.ts';
const feature = 'src/features/timeline/view.tsx';

describe('layer imports', () => {
  it('rejects core dependencies on pages, including type-only references and re-exports', () => {
    const imports = reverseImports(
      core,
      [
        "import type { A } from '@pages/content/a';",
        "export type { B } from '../../pages/content/b';",
        "type C = import('@src/pages/content/c').C;",
        "export { type D } from 'src/pages/content/d';",
        "import { type E } from '@/pages/content/e';",
        "import config from '/src/pages/page.json';",
      ].join('\n'),
    );
    expect([...imports]).toEqual([
      ['src/pages/content/a', 1],
      ['src/pages/content/b', 2],
      ['src/pages/content/c', 3],
      ['src/pages/content/d', 4],
      ['src/pages/content/e', 5],
      ['src/pages/page.json', 6],
    ]);
  });

  it('distinguishes erased type bindings, mixed bindings, side effects, and executable imports', () => {
    const imports = reverseImports(
      feature,
      [
        "export type * from '@/pages/types';",
        "import type { T } from '@src/pages/types';",
        "import { type U } from '../../pages/types';",
        "type V = import('@/pages/types').V;",
        "import { type X, run } from '@/pages/mixed';",
        "export * from '@pages/barrel';",
        "import '../../pages/sideEffect?raw';",
        "void import('@src/pages/lazy');",
        "void import('../../pages/loaders/' + action);",
        'void import(`../../pages/templates/${id}`);',
        "const page = require('@/pages/module');",
        "import legacy = require('@/pages/legacy');",
        "import.meta.glob(['../../pages/views/*.ts', './*.ts']);",
        "import {} from '@/pages/empty';",
        "export { type X, run } from '@/pages/mixedExport';",
      ].join('\n'),
    );
    expect([...imports.keys()]).toEqual([
      'src/pages/mixed',
      'src/pages/barrel',
      'src/pages/sideEffect',
      'src/pages/lazy',
      'src/pages/loaders/*',
      'src/pages/templates/*',
      'src/pages/module',
      'src/pages/legacy',
      'src/pages/views/*.ts',
      'src/pages/empty',
      'src/pages/mixedExport',
    ]);
  });

  it('finds a cycle through a barrel while excluding erased types and deferred reads', () => {
    const graph = new Map<string, Set<string>>();
    function add(file: string, source: string) {
      const eager = new Set<string>();
      reverseImports(file, source, eager);
      graph.set(file, eager);
    }
    add('src/core/selectors/index.ts', "export { read } from './service';");
    add('src/core/selectors/service.ts', "import '../composer';");
    add(
      'src/core/composer.ts',
      "import type { Key } from './selectors'; void import('./selectors');",
    );
    expect(initializationCycles(graph)).toEqual([]);
    add('src/core/composer.ts', "import { read } from '@/core/selectors';");
    expect(initializationCycles(graph)).toEqual([
      'Circular runtime imports: src/core/selectors/index.ts → src/core/selectors/service.ts → src/core/composer.ts → src/core/selectors/index.ts',
    ]);
  });

  it('keeps shared Bridge mechanics independent of site plugins in both directions', () => {
    const bridge = 'src/features/plugins/builtin';
    const chat = bridge + '/chatgptLocalBridge';
    const google = bridge + '/googleAiLocalBridge';
    expect([
      ...reverseImports(
        google + '/shared/runtime.ts',
        "import type { Defer } from '../../chatgptLocalBridge/wake';",
      ).keys(),
    ]).toEqual([chat + '/wake']);
    expect([
      ...reverseImports(
        chat + '/runtime.ts',
        "export * from '../googleAiLocalBridge/shared/opContext';",
      ).keys(),
    ]).toEqual([google + '/shared/opContext']);
    expect([
      ...reverseImports(
        'src/features/bridge/page/blobRelay.ts',
        "import '@/features/plugins/builtin/chatgptLocalBridge/docIdentity';",
      ).keys(),
    ]).toEqual([chat + '/docIdentity']);
    expect(
      reverseImports(
        chat + '/opContext.ts',
        "import './challengeGuard'; import '@/features/bridge/page/opContext';",
      ).size,
    ).toBe(0);
  });

  it('allows only packaged site data from the feature catalog and ignores comments and test fixtures', () => {
    const text = [
      "import manifest from '@/features/plugins/catalog/sites/chatgpt/site.json';",
      "import data from '../../features/plugins/catalog/sites/gemini/selector-data/input.json';",
      "import type { Host } from '@/features/plugins/types';",
      "export { type Host } from '@/features/plugins/types';",
      "// import '@/pages/fake';",
      'const example = "import(\'@/pages/quoted\')";',
      "import '@/features/plugins/catalog/sites/chatgpt/owner';",
      "import '@/features/plugins/other.json';",
      "import '@/features/plugins/catalog/sites/chatgpt/selector-data/code.ts';",
    ].join('\n');
    expect([...reverseImports(core, text).keys()]).toEqual([
      'src/features/plugins/catalog/sites/chatgpt/owner',
      'src/features/plugins/other.json',
      'src/features/plugins/catalog/sites/chatgpt/selector-data/code.ts',
    ]);
    for (const file of [
      'src/core/__tests__/helper.ts',
      'src/core/file.test.tsx',
      'src/features/a.spec.ts',
      'src/features/__fixtures__/page.ts',
      'src/pages/entry.ts',
    ]) {
      expect(reverseImports(file, text).size).toBe(0);
    }
  });
});

it('ratchets each importer and target pair, scanning staged, unstaged, and untracked files', () => {
  const root = mkdtempSync(join(tmpdir(), 'voyager-boundaries-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  function write(file: string, text: string) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  function snapshot() {
    git('add', '--all');
    return git('write-tree');
  }
  try {
    git('init', '--quiet');
    write(core, "import '@/features/legacy';");
    write(feature, "export * from '../../pages/old';");
    const base = snapshot();
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.org',
      'commit',
      '--no-gpg-sign',
      '-qm',
      'base',
    );
    expect(checkBoundaries(root, '0'.repeat(40))).toEqual(checkBoundaries(root, base));
    write(core, "import '../../features/legacy';\nimport '@/features/new';");
    git('add', core);
    write(feature, "export * from '@/pages/other';");
    write('src/core/new.ts', "import '@/features/legacy';");
    expect(checkBoundaries(root, base)).toEqual({
      retained: 1,
      errors: [
        'src/core/new.ts:1: forbidden dependency on src/features/legacy',
        core + ':2: forbidden dependency on src/features/new',
        feature + ':1: forbidden dependency on src/pages/other',
      ],
    });
    write(core, '');
    write(feature, '');
    write('src/core/new.ts', "import type { X } from '@/pages/contracts';");
    write(
      'src/core/selectors/source.ts',
      [
        "import type { Adapter } from '@/features/plugins/types';",
        "import catalog from '@/features/plugins/catalog/sites/gemini/site.json';",
        "import '@/features/legacy';",
      ].join('\n'),
    );
    const reduced = snapshot();
    write(core, "import '@/features/legacy';");
    expect(checkBoundaries(root, reduced)).toEqual({
      retained: 0,
      errors: [
        'src/core/new.ts:1: forbidden dependency on src/pages/contracts',
        'src/core/selectors/source.ts:3: forbidden dependency on src/features/legacy',
        core + ':1: forbidden dependency on src/features/legacy',
      ],
    });
    const sidebar = 'src/pages/content/gemsSidebar';
    write(sidebar + '/catalog.ts', "export { read } from './selectorQueries';");
    write(sidebar + '/selectorQueries.ts', "import './catalog';");
    expect(checkBoundaries(root, reduced).errors).toContain(
      `Circular runtime imports: ${sidebar}/catalog.ts → ${sidebar}/selectorQueries.ts → ${sidebar}/catalog.ts`,
    );
    expect(() => checkBoundaries(root, 'missing-base')).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

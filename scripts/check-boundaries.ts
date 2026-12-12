import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  initializationCycles,
  permitsLegacyImport,
  isLayerSource,
  reverseImports,
} from './lib/layerBoundaries';

/**
 * Compare importer/target pairs against the PR base. Merging a removal permanently
 * closes that exception, without maintaining an independent allowlist.
 */
export function checkBoundaries(root: string, baseRef?: string) {
  function git(...args: string[]): string {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  }
  function localBase(): string {
    const refs = git(
      'for-each-ref',
      '--format=%(refname)',
      'refs/remotes/origin/main',
      'refs/heads/main',
    )
      .trim()
      .split('\n');
    const main = refs.find((ref) => ref === 'refs/remotes/origin/main') || refs[0];
    return main ? git('merge-base', 'HEAD', main).trim() : 'HEAD';
  }
  // GitHub sends a zero object id for a push without a previous commit.
  const previousRef = baseRef && !/^0{40}$/.test(baseRef) ? baseRef : localBase();
  const base = git('rev-parse', '--verify', '--end-of-options', `${previousRef}^{tree}`).trim();
  const roots = ['--', 'src'];
  const previous = new Set(git('ls-tree', '-rz', '--name-only', base, ...roots).split('\0'));
  const changed = new Set(
    git('diff', '--name-only', '-z', '--no-renames', base, ...roots).split('\0'),
  );
  const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', ...roots)
    .split('\0')
    .filter(isLayerSource)
    .sort();
  const errors: string[] = [];
  const graph = new Map<string, Set<string>>();
  let retained = 0;
  for (const file of files) {
    const path = resolve(root, file);
    if (!existsSync(path)) continue;
    // Include pages in the graph so a cycle cannot hide behind a page-level re-export.
    const eager = new Set<string>();
    graph.set(file, eager);
    const edges = reverseImports(file, readFileSync(path, 'utf8'), eager);
    if (!edges.size) continue;
    const allowed = !previous.has(file)
      ? new Map<string, number>()
      : changed.has(file)
        ? reverseImports(file, git('cat-file', 'blob', `${base}:${file}`))
        : edges;
    for (const [target, line] of edges) {
      if (!permitsLegacyImport(file, target) || !allowed.has(target)) {
        errors.push(`${file}:${line}: forbidden dependency on ${target}`);
      } else retained++;
    }
  }
  errors.push(...initializationCycles(graph));
  return { errors, retained };
}

if (import.meta.main) {
  try {
    const { errors, retained } = checkBoundaries(process.cwd(), process.env.VOYAGER_BOUNDARY_BASE);
    if (errors.length) {
      for (const error of errors) console.error(error);
      process.exitCode = 1;
    } else {
      process.stdout.write(
        `Layer boundaries: core → pages, shared runtime/codecs → feature code and cross-plugin Bridge imports all clear. No synchronous import cycles in src. ${retained} existing reverse runtime dependencies.\n`,
      );
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

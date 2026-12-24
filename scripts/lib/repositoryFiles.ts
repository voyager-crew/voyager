import { sep } from 'node:path';

/** Match repository rules without treating a literal POSIX backslash as a separator. */
export function scanRepositoryFiles(root: string, pattern: string): string[] {
  const files = new Bun.Glob(pattern).scanSync({ cwd: root });
  return Array.from(files, (file) => (sep === '/' ? file : file.replaceAll(sep, '/')));
}

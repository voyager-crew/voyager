/**
 * Prints the opening quote of every released changelog note, oldest first:
 * `<version>\t<quote>`. Release prep reads it before choosing a new quote.
 * Usage: bun scripts/changelog-quotes.ts [locale]   (default zh, falls back to en)
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const NOTES = join(import.meta.dir, '..', 'src/pages/content/changelog/notes');
const locale = process.argv[2] ?? 'zh';

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

for (const version of readdirSync(NOTES).sort(compareVersions)) {
  const file = [locale, 'en']
    .map((lang) => join(NOTES, version, `${lang}.md`))
    .find((path) => existsSync(path));
  if (!file) continue;
  const quote = readFileSync(file, 'utf8')
    .split('\n')
    .find((line) => line.startsWith('>'));
  if (quote) console.log(`${version}\t${quote.replace(/^>\s*/, '')}`);
}

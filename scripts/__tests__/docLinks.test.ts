/**
 * Every relative markdown link resolves, and every repository path an agent
 * instruction names in backticks exists. VitePress checks docs/ itself when it
 * builds, so docs/** is left to it.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');

function isCheckedDoc(file: string): boolean {
  return (
    file.endsWith('.md') &&
    // VitePress resolves these links during docs:build.
    !file.startsWith('docs/') &&
    // Release notes render inside the extension, where /guide/... links are docs-site routes.
    !file.startsWith('src/pages/content/changelog/notes/') &&
    !file.startsWith('node_modules/') &&
    !file.includes('/node_modules/') &&
    !file.startsWith('dist_') &&
    !file.includes('/dist/')
  );
}

/** The files agents follow as instructions; their backticked paths are commands to open a file. */
function isAgentInstruction(file: string): boolean {
  return (
    /(?:^|\/)(?:AGENTS|CLAUDE)\.md$/.test(file) ||
    file === 'CODING_STANDARDS.md' ||
    /^\.claude\/rules\/[^/]+\.md$/.test(file) ||
    /^\.agents\/skills\/.+\.md$/.test(file)
  );
}

function markdownFiles(): string[] {
  return execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.md'],
    { cwd: ROOT, encoding: 'utf8' },
  )
    .split('\0')
    .filter((file) => isCheckedDoc(file) && existsSync(path.join(ROOT, file)));
}

interface Line {
  readonly number: number;
  /** The line with fenced code removed; inline code spans are kept for path checks. */
  readonly text: string;
}

/** Lines outside fenced code blocks, which hold commands and examples rather than links. */
function proseLines(source: string): Line[] {
  const lines: Line[] = [];
  let fence: string | undefined;
  source.split('\n').forEach((text, index) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(text)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
      return;
    }
    if (!fence) lines.push({ number: index + 1, text });
  });
  return lines;
}

const withoutCodeSpans = (text: string): string => text.replace(/(`+)[^`]*?\1/g, '');

/** GitHub's heading anchor: lowercase, punctuation dropped except - and _, spaces to -. */
function slug(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

const anchorCache = new Map<string, Set<string>>();

function anchorsOf(file: string): Set<string> {
  const cached = anchorCache.get(file);
  if (cached) return cached;
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  for (const { text } of proseLines(readFileSync(file, 'utf8'))) {
    const heading = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(text)?.[1];
    if (heading !== undefined) {
      const base = slug(heading);
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      anchors.add(count === 0 ? base : `${base}-${count}`);
    }
    for (const match of text.matchAll(/<a\s+(?:[^>]*\s)?(?:id|name)="([^"]+)"/g)) {
      anchors.add(match[1]);
    }
  }
  anchorCache.set(file, anchors);
  return anchors;
}

const LINK = /!?\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const REFERENCE = /^ {0,3}\[[^\]]+\]:\s*(<[^>]*>|\S+)/;

function linkProblem(doc: string, rawTarget: string): string | undefined {
  const target = rawTarget.replace(/^<|>$/g, '');
  // External links, protocol-relative links and template placeholders.
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//') || target.includes('{{')) {
    return undefined;
  }
  const hashAt = target.indexOf('#');
  const pathPart = hashAt === -1 ? target : target.slice(0, hashAt);
  const anchor = hashAt === -1 ? '' : target.slice(hashAt + 1);
  const docPath = path.join(ROOT, doc);
  let resolved = docPath;
  if (pathPart) {
    const clean = decodeURIComponent(pathPart.split('?')[0]);
    resolved = clean.startsWith('/')
      ? path.join(ROOT, clean)
      : path.resolve(path.dirname(docPath), clean);
    if (!existsSync(resolved)) return path.relative(ROOT, resolved) || '.';
  }
  if (anchor && resolved.endsWith('.md') && statSync(resolved).isFile()) {
    // GitHub line anchors (#L10, #L10-L20) point into the rendered source.
    if (/^L\d+(?:-L\d+)?$/.test(anchor)) return undefined;
    if (!anchorsOf(resolved).has(decodeURIComponent(anchor).toLowerCase())) {
      return `${path.relative(ROOT, resolved)}#${anchor}`;
    }
  }
  return undefined;
}

/** `src/...`-style paths with an extension; globs, placeholders and line suffixes are not paths. */
const REPO_PATH = /^(?:src|scripts|\.agents|\.claude|\.github)\/[^\s*{}<>[\]$|]+\.[A-Za-z0-9]+$/;

function codePathProblem(span: string): string | undefined {
  const candidate = span.replace(/(?::\d+(?:[-,]\d+)*)+$/, '').replace(/#.*$/, '');
  if (!REPO_PATH.test(candidate)) return undefined;
  return existsSync(path.join(ROOT, candidate)) ? undefined : candidate;
}

function problems(): string[] {
  const found: string[] = [];
  for (const doc of markdownFiles()) {
    const agentFile = isAgentInstruction(doc);
    for (const { number, text } of proseLines(readFileSync(path.join(ROOT, doc), 'utf8'))) {
      const prose = withoutCodeSpans(text);
      const targets = [...prose.matchAll(LINK)].map((match) => match[1]);
      const reference = REFERENCE.exec(prose)?.[1];
      if (reference) targets.push(reference);
      for (const target of targets) {
        const missing = linkProblem(doc, target);
        if (missing) found.push(`${doc}:${number} -> ${missing}`);
      }
      if (!agentFile) continue;
      for (const match of text.matchAll(/(`+)([^`]+?)\1/g)) {
        const missing = codePathProblem(match[2].trim());
        if (missing) found.push(`${doc}:${number} -> \`${missing}\``);
      }
    }
  }
  return found;
}

describe('markdown links', () => {
  it('resolve to files and headings that exist', () => {
    const found = problems();
    expect(
      found,
      `Fix or remove these links and backticked paths (file:line -> missing target):\n${found.join('\n')}`,
    ).toEqual([]);
  });
});

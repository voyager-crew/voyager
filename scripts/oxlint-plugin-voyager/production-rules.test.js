import { afterAll, describe, expect, it } from 'vitest';

import { cleanupFixtures, lintFiles, repositoryFixture } from './testing.mjs';

afterAll(cleanupFixtures);

const CONTENT = 'src/pages/content/scratch.ts';

function findings(source, rule, filename = CONTENT) {
  const target = repositoryFixture(source, filename);
  return lintFiles([target.file], undefined, target.workspace).diagnostics.filter(
    (entry) => entry.code === `voyager(${rule})`,
  );
}

function expectFlagged(source, rule, message, filename, count = 1) {
  const errors = findings(source, rule, filename);
  expect(errors).toHaveLength(count);
  for (const error of errors) {
    expect(error.severity).toBe('error');
    expect(error.message).toMatch(message);
  }
}

describe('no-full-page-reload', () => {
  it.each([
    'location.reload();',
    "window.location.assign('/app');",
    "document.location.replace('/app');",
    'globalThis.location.reload();',
    "location.href = '/app';",
    "window.location.href = '/app';",
    "window.location = '/app';",
    "document.location.href = '/app';",
  ])('rejects %s in any production file', (source) => {
    expectFlagged(source, 'no-full-page-reload', /History API\/router events/, 'src/core/nav.ts');
  });

  it('allows History API navigation, reads, and a local named location', () => {
    expect(
      findings(
        `history.pushState(null, '', '/app');
         export const here = location.href;
         const location = { reload() {}, href: '' };
         location.reload();
         location.href = '/x';`,
        'no-full-page-reload',
      ),
    ).toEqual([]);
  });

  it('leaves test files alone', () => {
    expect(findings('location.reload();', 'no-full-page-reload', 'src/core/nav.test.ts')).toEqual(
      [],
    );
  });
});

describe('no-unapproved-host-request', () => {
  it.each([
    "fetch('/api/conversation');",
    "window.fetch('/api/conversation');",
    "globalThis.fetch('/api/conversation');",
    "self.fetch('/api/conversation');",
    'new XMLHttpRequest();',
  ])('rejects %s on a host page', (source) => {
    expectFlagged(source, 'no-unapproved-host-request', /explicit approval/, CONTENT);
  });

  it('checks plugin code too', () => {
    expectFlagged(
      "fetch('/api');",
      'no-unapproved-host-request',
      /explicit approval/,
      'src/features/plugins/builtin/scratch.ts',
    );
  });

  it('allows injected fetchers, fetch-named members and types, and other folders', () => {
    expect(
      findings(
        `interface Deps { fetch: (url: string) => Promise<Response> }
         declare const context: Deps;
         export class Loader { fetch(url: string) { return context.fetch(url); } run() { return this.fetch('/a'); } }`,
        'no-unapproved-host-request',
      ),
    ).toEqual([]);
    expect(findings("fetch('/api');", 'no-unapproved-host-request', 'src/core/net.ts')).toEqual([]);
  });

  it('allows a local binding named fetch', () => {
    expect(
      findings(
        'export function load(fetch: (u: string) => void) { fetch("/a"); }',
        'no-unapproved-host-request',
      ),
    ).toEqual([]);
  });
});

describe('no-raw-is-trusted', () => {
  it.each([
    'export const real = (e: Event) => e.isTrusted;',
    'export const real = (e?: Event) => e?.isTrusted;',
  ])('rejects %s', (source) => {
    expectFlagged(source, 'no-raw-is-trusted', /isUserEvent/, 'src/core/input.ts');
  });

  it('allows identifiers containing the word and the helper itself', () => {
    expect(
      findings(
        'declare function isTrustedExtensionPageSender(s: unknown): boolean; export const ok = isTrustedExtensionPageSender({});',
        'no-raw-is-trusted',
        'src/core/input.ts',
      ),
    ).toEqual([]);
    expect(
      findings(
        'export const real = (e: Event) => e.isTrusted;',
        'no-raw-is-trusted',
        'src/core/utils/userEvent.ts',
      ),
    ).toEqual([]);
  });
});

describe('no-default-export', () => {
  it.each([
    'export default function x() {}',
    'const x = 1; export default x;',
    'const x = 1; export { x as default };',
  ])('rejects %s', (source) => {
    expectFlagged(source, 'no-default-export', /^Use a named export\.$/, 'src/core/x.ts');
  });

  it('allows named exports and declaration files', () => {
    expect(findings('export const x = 1; export { x as y };', 'no-default-export')).toEqual([]);
    expect(
      findings(
        "declare module '*.css' { const css: string; export default css; }",
        'no-default-export',
        'src/types.d.ts',
      ),
    ).toEqual([]);
  });
});

describe('gv-class-prefix', () => {
  it.each([
    ["el.classList.add('active');", 1],
    ["el.classList.add('gv-ok', 'bad');", 1],
    ["el.classList.toggle('open', true);", 1],
    ["el.className = 'gv-a host-b';", 1],
    ['el.className = `plain`;', 1],
  ])('rejects %s', (body, count) => {
    expectFlagged(
      `declare const el: HTMLElement; ${body}`,
      'gv-class-prefix',
      /Prefix classes Voyager adds with gv-/,
      CONTENT,
      count,
    );
  });

  it('allows gv- classes, computed names, removals, and files outside host pages', () => {
    expect(
      findings(
        `declare const el: HTMLElement; declare const name: string;
         el.classList.add('gv-a', 'gv-b');
         el.classList.toggle('gv-open', true);
         el.classList.add(name);
         el.classList.remove('active');
         el.className = 'gv-a  gv-b';
         el.className = '';`,
        'gv-class-prefix',
      ),
    ).toEqual([]);
    expect(
      findings(
        "declare const el: HTMLElement; el.classList.add('active');",
        'gv-class-prefix',
        'src/pages/popup/scratch.ts',
      ),
    ).toEqual([]);
  });
});

describe('no-html-sink', () => {
  const VERB = 'src/features/plugins/verbs/scratch/index.ts';

  it.each([
    "el.innerHTML = '';",
    'el.outerHTML = text;',
    'el.innerHTML += text;',
    "el.insertAdjacentHTML('beforeend', text);",
    'document.createRange().createContextualFragment(text);',
    'document.write(text);',
    'window.document.writeln(text);',
    "new DOMParser().parseFromString(text, 'text/html');",
    "new DOMParser().parseFromString(text, 'application/xhtml+xml');",
    'new DOMParser().parseFromString(text, type);',
  ])('rejects %s in plugin engine code', (body) => {
    expectFlagged(
      `declare const el: HTMLElement; declare const text: string; declare const type: DOMParserSupportedType; ${body}`,
      'no-html-sink',
      /createElement\/textContent.*\(DECISIONS C2\)/,
      VERB,
    );
  });

  it('allows text and attribute APIs, reads, inert parse types, and a local document', () => {
    expect(
      findings(
        `declare const el: HTMLElement; declare const text: string;
         el.textContent = text;
         el.setAttribute('title', text);
         export const html = el.innerHTML;
         new DOMParser().parseFromString(text, 'image/svg+xml');
         const document = { write(_: string) {} };
         document.write(text);`,
        'no-html-sink',
        VERB,
      ),
    ).toEqual([]);
  });

  it('covers only the engine folders and skips tests', () => {
    const source = "declare const el: HTMLElement; el.innerHTML = '';";
    for (const folder of ['runtime', 'manifest', 'sites', 'remote', 'builtin']) {
      expect(findings(source, 'no-html-sink', `src/features/plugins/${folder}/x.ts`)).toHaveLength(
        1,
      );
    }
    expect(findings(source, 'no-html-sink', 'src/features/plugins/local/x.ts')).toEqual([]);
    expect(findings(source, 'no-html-sink', CONTENT)).toEqual([]);
    expect(findings(source, 'no-html-sink', 'src/features/plugins/verbs/x.test.ts')).toEqual([]);
  });
});

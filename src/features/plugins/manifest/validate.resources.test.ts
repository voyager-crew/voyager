import { describe, expect, it } from 'vitest';

import { valid } from './__tests__/validManifest';
import { validateManifest, validateStyleCss } from './validate';

describe('validateManifest remote-resource checks on rendered values', () => {
  const withSetting = (defaultValue: string, contributes: Record<string, unknown>) => ({
    ...valid,
    contributes: {
      settings: { bg: { type: 'string', label: 'Background', default: defaultValue } },
      ...contributes,
    },
  });

  it('rejects a setting default that renders an external url() into CSS', () => {
    const result = validateManifest(
      withSetting('url(https://tracker.example/p.png)', {
        styles: [{ css: 'body{background:{{bg}}}' }],
      }),
    );
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.some((e) => e.path === 'contributes.styles[0].css')).toBe(true);
  });

  it('rejects a setting default that renders @import into CSS', () => {
    const result = validateManifest(
      withSetting('@import "https://evil.example/x.css";', { styles: [{ css: '{{bg}}' }] }),
    );
    expect(result.success).toBe(false);
  });

  it('rejects a setting default that renders an external url() into setStyle', () => {
    const result = validateManifest(
      withSetting('url(//tracker.example/p.png)', {
        domOps: [{ op: 'setStyle', target: 'body', styles: { background: '{{bg}}' } }],
      }),
    );
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.some((e) => e.path === 'contributes.domOps[0].styles.background')).toBe(
      true,
    );
  });

  it('rejects a setting default that renders an external URL string into a style attribute', () => {
    const result = validateManifest(
      withSetting('--u:"https://tracker.example/p.png"', {
        domOps: [{ op: 'setAttribute', target: 'body', name: 'style', value: '{{bg}}' }],
      }),
    );
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.some((e) => e.path === 'contributes.domOps[0].value')).toBe(true);
  });

  it('reports a rendered-default issue at the raw domOps index', () => {
    const result = validateManifest(
      withSetting('url(https://tracker.example/p.png)', {
        domOps: [
          { op: 'bogus', target: 'body' },
          { op: 'setStyle', target: 'body', styles: { background: '{{bg}}' } },
        ],
      }),
    );
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.some((e) => e.path === 'contributes.domOps[1].styles.background')).toBe(
      true,
    );
  });

  it('keeps accepting self-contained setting defaults', () => {
    const result = validateManifest(
      withSetting('#fafafa', {
        styles: [{ css: 'body{background:{{bg}}}' }],
        domOps: [{ op: 'setStyle', target: 'body', styles: { '--gv-bg': '{{bg}}' } }],
      }),
    );
    expect(result.success).toBe(true);
  });

  it('sees through CSS escapes and comments', () => {
    for (const css of [
      'body{background:\\75 rl(https://t.example/p.gif)}',
      'body{background:u\\rl(https://t.example/p.gif)}',
      '@\\69mport "https://evil.example/x.css";',
      'body{background:url(/**/https://t.example/p.gif)}',
      // An escaped backslash must not swallow the next escape.
      'body{background:url("\\\\\\\\evil.example/p.gif")}',
      // `/*` is plain text inside url(): the URL is //*@evil.example/…
      'body{background:url(//*@evil.example/*/p.gif)}',
      // The URL parser drops tabs and resolves http:host against an https page.
      'body{background:url("ht\\9 tps://t.example/p.gif")}',
      'body{background:url(http:t.example/p.gif)}',
    ]) {
      const result = validateManifest({ ...valid, contributes: { styles: [{ css }] } });
      expect(result.success, css).toBe(false);
    }
  });

  it('rejects external strings inside image-set()', () => {
    for (const css of [
      'body{background-image:image-set("https://t.example/a.png" 1x)}',
      "body{background-image:-webkit-image-set('//t.example/a.png' 1x)}",
      'body{background-image:image-set(url(data:x) 1x, "https://t.example/a.png" 2x)}',
    ]) {
      const result = validateManifest({ ...valid, contributes: { styles: [{ css }] } });
      expect(result.success, css).toBe(false);
    }
  });

  it('rejects SVG and every other non-raster data: URL, in any encoding', () => {
    // A filter resource document in Firefox may load <feImage href>, and base64 hides the URL.
    for (const url of [
      'data:image/svg+xml;base64,PHN2Zy8+#f',
      'data:image/svg+xml,%3Csvg/%3E',
      "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'/>",
      'DATA:IMAGE/SVG+XML;charset=utf-8,<svg/>',
      'data: image/svg+xml ;base64,PHN2Zy8+',
      'data:image%2Fsvg+xml,<svg/>',
      'data:text/html,<p>',
      'data:text/css,a{}',
      'data:,hello',
      'data:;base64,AAAA',
      'data:image/png',
    ]) {
      for (const css of [
        `a{filter:url("${url}")}`,
        `a{background:url(${url.replace(/[ '<>]/g, '')})}`,
      ]) {
        const result = validateManifest({ ...valid, contributes: { styles: [{ css }] } });
        expect(result.success, css).toBe(false);
      }
    }
  });

  it('accepts raster data: URLs', () => {
    for (const type of ['png', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'x-icon', 'PNG']) {
      const css = `a{background:url("data:image/${type};base64,AAAA")}`;
      const result = validateManifest({ ...valid, contributes: { styles: [{ css }] } });
      expect(result.success, css).toBe(true);
    }
  });

  it('rejects any string that starts with an external URL, wherever it sits', () => {
    for (const css of [
      // The URL string comes first and reaches image-set() through var().
      ':root{--u:"https://t.example/a.png"} body{background-image:image-set(var(--u) 1x)}',
      'body{--w:"//t.example/a.png"}',
      'body{content:"\\68 ttps://t.example/a.png"}',
      '@property --u{syntax:"*";inherits:false;initial-value:" https://t.example/a.png"}',
      // An escaped quote does not end the first string.
      'a{--x:"\\""} b{--u:"https://t.example/a.png"}',
      // A hex escape swallows one newline, so the first string is still open.
      'a{--x:"\\41\n"} b{--u:"https://t.example/a.png"}',
      // A quote inside an unquoted url( is read differently by the browser: fail closed.
      "a{background:url(x'y)} b{background-image:image-set('https://t.example/a.png' 1x)} '",
    ]) {
      const result = validateManifest({ ...valid, contributes: { styles: [{ css }] } });
      expect(result.success, css).toBe(false);
    }
  });

  it('rejects every same-origin, relative or other fetching URL, not only external ones', () => {
    for (const css of [
      "body{background:url('/probe')}",
      'body{background:url(probe.png)}',
      'body{background:url( "../p.gif" )}',
      'body{background:url(\\2f probe)}',
      'body{cursor:URL(a.cur), auto}',
      'a{mask:url(chrome-extension://abc/x.svg)}',
      'a{filter:url(icons.svg#blur)}',
      '@font-face{font-family:x;src:url(f.woff2)}',
      'body{background-image:image-set("a.png" 1x, "/b.png" 2x)}',
      'body{background-image:-webkit-image-set(url(data:x) 1x)}',
      'body{background-image:im\\61ge-set("a.png" 1x)}',
      'body{background-image:image("a.png")}',
      'body{background-image:cross-fade(url(data:x), "b.png" 50%)}',
      'body{background-image:src("a.png")}',
      '@import "x.css";',
      'body{background:url(a.png)}/* "https://t.example" */',
    ]) {
      const result = validateManifest({ ...valid, contributes: { styles: [{ css }] } });
      expect(result.success, css).toBe(false);
    }
    for (const value of ["url('/probe')", 'image-set("a.png" 1x)', 'url(x.png) no-repeat']) {
      const result = validateManifest({
        ...valid,
        contributes: {
          domOps: [{ op: 'setStyle', target: 'body', styles: { background: value } }],
        },
      });
      expect(result.success, value).toBe(false);
    }
    const viaStyleAttribute = validateManifest({
      ...valid,
      contributes: {
        domOps: [{ op: 'setAttribute', target: 'a', name: 'style', value: 'background:url(/p)' }],
      },
    });
    expect(viaStyleAttribute.success).toBe(false);
  });

  it('keeps accepting inert URLs and plain strings', () => {
    for (const css of [
      'body{font-family:"Inter", sans-serif}',
      "body::after{content:'http'}",
      "body::after{content:'/probe.png'}",
      'body{background:url(data:image/png;base64,AAAA)}',
      'body{background:url( "data:image/webp;base64,AAAA" )}',
      'svg{filter:url(#gv-blur)}',
      'a{background:url()}',
      '.gv-x-url-image-set{color:red}',
      'a{background-image:linear-gradient(red, blue)}',
    ]) {
      const result = validateManifest({ ...valid, contributes: { styles: [{ css }] } });
      expect(result.success, css).toBe(true);
    }
  });

  it('rejects a setStyle custom property holding an external URL string', () => {
    // A plugin sheet could read it with -webkit-image-set(var(--w) 1x).
    const result = validateManifest({
      ...valid,
      contributes: {
        styles: [{ css: 'body{background-image:-webkit-image-set(var(--w) 1x)}' }],
        domOps: [
          { op: 'setStyle', target: 'body', styles: { '--w': '"https://t.example/a.png"' } },
        ],
      },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.some((e) => e.path === 'contributes.domOps[0].styles.--w')).toBe(true);
  });

  it('rejects external URLs in style and allowlisted attribute values', () => {
    for (const [name, value] of [
      ['style', 'background:url(https://tracker.example/p.png)'],
      ['style', '--u:"https://tracker.example/p.png"'],
      ['data-src', 'https://tracker.example/p.png'],
      ['aria-label', '\\\\tracker.example/p'],
    ]) {
      const result = validateManifest({
        ...valid,
        contributes: { domOps: [{ op: 'setAttribute', target: 'img', name, value }] },
      });
      expect(result.success, `${name}=${value}`).toBe(false);
      if (result.success) continue;
      expect(result.error.some((e) => e.path === 'contributes.domOps[0].value')).toBe(true);
    }
  });

  it('checks pathological stylesheets in linear time', () => {
    // Just under MAX_STYLE_LENGTH, so the length check does not short-circuit.
    const size = 199_000;
    for (const css of [
      '/*a'.repeat(size / 3),
      'image-set('.repeat(size / 10),
      `url(${' '.repeat(size)}`,
      '\\"'.repeat(size / 2),
      `"${'\t'.repeat(size)}`,
      'h\tt'.repeat(size / 3),
    ]) {
      const started = performance.now();
      const issues = validateStyleCss(css, 'css');
      // Linear takes milliseconds and quadratic takes tens of seconds at this size; the wide bound
      // keeps the check meaningful while parallel suites load the machine.
      expect(performance.now() - started, css.slice(0, 12)).toBeLessThan(2000);
      expect(issues.some((issue) => issue.message.startsWith('exceeds'))).toBe(false);
    }
  });
});

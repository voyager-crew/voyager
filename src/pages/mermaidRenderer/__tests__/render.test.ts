// @vitest-environment-options { "url": "chrome-extension://test-extension-id/src/pages/mermaidRenderer/index.html" }
import { describe, expect, it } from 'vitest';

import type { MermaidPalette } from '@/core/utils/mermaidPaletteValues';

import { renderMermaidDocument } from '../render';

const URL = 'https://attacker.example/x.png';
const ATTACKER = 'attacker.example';

function parsedSvg(markup: string): SVGSVGElement | null {
  const template = document.createElement('template');
  template.innerHTML = markup;
  return template.content.querySelector('svg');
}

function render(
  code: string,
  theme: 'light' | 'dark' = 'light',
  lightExport = false,
  palette: MermaidPalette = 'neutral',
) {
  return renderMermaidDocument({ id: 'mermaid-test', code, theme, palette, lightExport });
}

const ATTACKS: Array<[string, string]> = [
  [
    'a flowchart image node',
    `flowchart TD\n  A@{ img: "${URL}", label: "pic", pos: "t", h: 60 }\n  A --> B`,
  ],
  ['an unquoted image node', `flowchart TD\n  A@{ img: ${URL} }\n  A --> B`],
  [
    'a sequence participant icon',
    `sequenceDiagram\n  participant A\n  properties A: {"class": "internal-service-actor", "icon": "${URL}"}\n  A->>A: hi`,
  ],
  ['an <img> in a label', `flowchart TD\n  A["<img src='${URL}'> pic"] --> B`],
  [
    'an <img> in an HTML label',
    `%%{init: {"flowchart": {"htmlLabels": true}}}%%\nflowchart TD\n  A["<img src='${URL}'> pic"] --> B`,
  ],
  [
    'a themeCSS directive',
    `%%{init: {"themeCSS": ".node rect { fill: url(${URL}) }"}}%%\nflowchart TD\n  A --> B`,
  ],
  [
    'a themeCSS front matter',
    `---\nconfig:\n  themeCSS: ".node rect { fill: url(${URL}) }"\n---\nflowchart TD\n  A --> B`,
  ],
  ['a click link', `flowchart TD\n  A --> B\n  click A href "${URL}" _blank`],
  ['a markdown link', `flowchart TD\n  A["\`[docs](${URL})\`"] --> B`],
  [
    'a class style with a url fill',
    `classDiagram\n  class A\n  style A fill:url(https://${ATTACKER}/x.svg)`,
  ],
  [
    'a class with a url fill',
    `classDiagram\n  class A:::pic\n  classDef pic fill:url(//${ATTACKER}/x.svg)`,
  ],
  [
    'a state classDef with a url fill',
    `stateDiagram-v2\n  classDef pic fill:url(${URL})\n  A --> B\n  class A pic`,
  ],
];

const LEGIT: Array<[string, string, readonly string[]]> = [
  [
    'a flowchart with classes, styles, a callback and URL-like labels',
    [
      'flowchart TD',
      '  A["See https://example.com/docs and src/app.ts"] --> B("http://example.org is text")',
      '  B --> C["literal @{ img: https://example.com } syntax"]',
      '  classDef warm fill:#f96,stroke:#333,stroke-width:2px',
      '  class A warm',
      '  style B fill:#bbf,stroke:#f66',
      '  click A callback "Open the docs"',
    ].join('\n'),
    ['https://example.com/docs', 'src/app.ts', 'is text', 'literal @{ img:', '} syntax'],
  ],
  [
    'a sequence diagram with URL-like messages',
    'sequenceDiagram\n  participant A\n  participant B\n  A->>B: GET https://example.com/api/items\n  Note right of B: see src/app.ts\n  B-->>A: 200',
    ['GET https://example.com/api/items', 'see src/app.ts', '200'],
  ],
  [
    'a class diagram with a style',
    'classDiagram\n  class Animal {\n    +String name\n  }\n  Animal <|-- Dog\n  style Dog fill:#f9f,stroke:#333',
    ['Animal', 'Dog', 'String name'],
  ],
  [
    'a gantt chart',
    'gantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  todayMarker off\n  section Build\n  Design :a1, 2024-01-01, 3d\n  Ship :after a1, 2d',
    ['Plan', 'Build', 'Design', 'Ship'],
  ],
  [
    'a mindmap',
    'mindmap\n  root((Voyager))\n    Timeline\n    Folders\n      Sync',
    ['Voyager', 'Timeline', 'Folders', 'Sync'],
  ],
  [
    'emphasis tags and an ampersand',
    'flowchart TD\n  A[<b>Prepare</b><br/>Dry portafilter] --> B[<em>Dose &amp; extract</em>]',
    ['Prepare', 'Dry portafilter', 'Dose & extract'],
  ],
];

describe('isolated Mermaid document output', () => {
  it.each(ATTACKS)('returns no fetching or navigating markup: %s', async (_, source) => {
    const result = await render(source);
    expect(result.errorMessage).toBeNull();
    expect(result.svg).toMatch(/^<svg[\s>]/);
    const template = document.createElement('template');
    template.innerHTML = result.svg;
    expect(template.content.querySelector('img, image, a, link, iframe, foreignObject')).toBeNull();
    // A URL may stay visible as label text, but no attribute or style may point at it.
    for (const element of template.content.querySelectorAll('*')) {
      for (const attribute of Array.from(element.attributes)) {
        expect(attribute.value).not.toContain(ATTACKER);
      }
    }
    expect(template.content.querySelector('style')).toBeNull();
  });

  it.each(LEGIT)('preserves the diagram labels: %s', async (_, source, labels) => {
    const result = await render(source);
    expect(result.errorMessage).toBeNull();
    // Long labels wrap into separate lines, so compare without whitespace.
    const text = (parsedSvg(result.svg)?.textContent ?? '').replace(/\s+/g, '');
    for (const label of labels) expect(text).toContain(label.replace(/\s+/g, ''));
  });

  it('keeps classDef and style colors, which the theme does not override', async () => {
    const result = await render(
      'flowchart TD\n  A[Warm] --> B[Styled]\n  classDef warm fill:#f96,stroke:#333\n  class A warm\n  style B fill:#bbf,stroke:#f66',
    );
    const svg = parsedSvg(result.svg);
    const styleOf = (label: string) =>
      Array.from(svg?.querySelectorAll('.pele-node') ?? [])
        .find((node) => node.textContent === label)
        ?.querySelector('rect')
        ?.getAttribute('style')
        ?.replace(/\s+/g, '') ?? '';
    expect(styleOf('Warm')).toContain('fill:#f96');
    expect(styleOf('Warm')).toContain('stroke:#333');
    expect(styleOf('Styled')).toContain('fill:#bbf');
    expect(styleOf('Styled')).toContain('stroke:#f66');
  });

  it('pins the requested palette on the page copy and a light palette on the export copy', async () => {
    const dark = await render('flowchart TD\n  A --> B', 'dark', true);
    const light = await render('flowchart TD\n  A --> B', 'light', true);
    const background = (markup: string | null) =>
      parsedSvg(markup ?? '')?.style.getPropertyValue('--pele-bg');

    expect(background(light.svg)).toBe('#ffffff');
    expect(light.lightExportSvg).toBeNull();
    expect(background(dark.svg)).not.toBe('#ffffff');
    expect(background(dark.lightExportSvg)).toBe('#ffffff');
    expect(parsedSvg(dark.lightExportSvg ?? '')?.textContent).toBe(
      parsedSvg(dark.svg)?.textContent,
    );
  });

  it.each([
    ['gemini', '#e8f0fe', '#1f3760'],
    ['classic', '#ececff', '#2a2c2d'],
    ['neutral', '#f3f3f3', '#2b2c2e'],
  ] as const)(
    'draws in the requested %s palette, its light variant on the export copy',
    async (palette, lightSurface, darkSurface) => {
      const dark = await render('flowchart TD\n  A --> B', 'dark', true, palette);
      const light = await render('flowchart TD\n  A --> B', 'light', false, palette);
      const surface = (markup: string | null) =>
        parsedSvg(markup ?? '')?.style.getPropertyValue('--pele-surface');

      expect(surface(light.svg)).toBe(lightSurface);
      expect(surface(dark.svg)).toBe(darkSurface);
      expect(surface(dark.lightExportSvg)).toBe(lightSurface);
    },
  );

  it('draws $$ labels as MathML formulas and leaves no TeX source behind', async () => {
    const result = await render('flowchart LR\n  A["$$x^2 + \\frac{1}{2}$$"] --> B[Plain]');
    expect(result.errorMessage).toBeNull();
    const svg = parsedSvg(result.svg);
    const box = svg?.querySelector('foreignObject');
    const math = box?.querySelector('math');

    expect(math?.namespaceURI).toBe('http://www.w3.org/1998/Math/MathML');
    expect(math?.querySelector('mfrac')).not.toBeNull();
    expect(math?.querySelector('annotation, semantics')).toBeNull();
    expect(svg?.textContent).not.toContain('\\frac');
    expect(svg?.textContent).toContain('Plain');
  });

  it('keeps TeX KaTeX cannot parse as label text', async () => {
    const result = await render('flowchart LR\n  A["$$\\frac{1}{$$"] --> B');
    expect(result.errorMessage).toBeNull();
    const svg = parsedSvg(result.svg);
    expect(svg?.querySelector('foreignObject')).toBeNull();
    expect(svg?.textContent).toContain('\\frac{1}{');
  });

  it('skips the light copy when export does not need it', async () => {
    const result = await render('flowchart TD\n  A --> B', 'dark', false);
    expect(result.errorMessage).toBeNull();
    expect(result.lightExportSvg).toBeNull();
  });

  it('pins the generic font the labels were measured in', async () => {
    const result = await render('flowchart TD\n  A --> B');
    expect(parsedSvg(result.svg)?.getAttribute('style')).toContain('system-ui');
  });

  it('returns a capped syntax error and no SVG for a diagram that does not parse', async () => {
    const result = await render(
      `flowchart TD\n  A[Call foo(${'x'.repeat(200)})] --> B`,
      'dark',
      true,
    );
    expect(result.svg).toBe('');
    expect(result.lightExportSvg).toBeNull();
    expect(result.errorMessage).toMatch(/^Parse error/);
    expect(result.errorMessage!.length).toBeLessThanOrEqual(103);
  });

  it('returns an error for text that is no diagram', async () => {
    const result = await render('just some prose\nwith lines');
    expect(result.svg).toBe('');
    expect(result.errorMessage).toBeTruthy();
  });
});

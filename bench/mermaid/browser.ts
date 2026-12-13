import { mermaidExportHtml } from '@/features/export/services/exportCodeBlocks';
import { rasterizeMermaidSvgImages } from '@/features/export/services/mermaidSvgImage';
import { modelOutputSamples } from '@/pages/content/mermaid/__tests__/modelOutputSamples';
import { normalizeMermaidCode } from '@/pages/content/mermaid/source';
import type { MermaidRenderResult, MermaidTheme } from '@/pages/mermaidRenderer/protocol';
import { renderMermaidDocument } from '@/pages/mermaidRenderer/render';

const samples = {
  ...Object.fromEntries(modelOutputSamples.map((source, i) => ['model-' + (i + 1), source])),
  math: String.raw`flowchart LR
  A["$$x^2+y^2$$"] --> B["$$\sqrt{25}$$"]`,
  emphasis: 'flowchart LR\n  A["<b>Start</b>"] --> B["Finish"]',
  state: 'stateDiagram-v2\n  [*] --> Reading\n  Reading --> Done: End\n  Done --> [*]',
  timeline: 'timeline\n  title Releases\n  2025 : Alpha\n  2026 : Beta',
  pie: 'pie title Shares\n  "One" : 60\n  "Two" : 40',
  image: 'flowchart TD\n  A@{ img: "avatar", label: "Useful image label" }\n  A --> B[Next step]',
  styles:
    'flowchart TD\n  A[Warm] --> B[Styled] --> C[Default]\n  classDef warm fill:#f96,stroke:#333,stroke-width:2px\n  class A warm\n  style B fill:#bbf,stroke:#f66',
  class:
    'classDiagram\n  class Animal {\n    +String name\n  }\n  Animal <|-- Dog\n  style Dog fill:#f9f,stroke:#333',
  gantt:
    'gantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  todayMarker off\n  section Build\n  Design :a1, 2024-01-01, 3d\n  Ship :after a1, 2d',
  mindmap: 'mindmap\n  root((Voyager))\n    Timeline\n    Folders\n      Sync',
};

const stage = document.createElement('main');
stage.style.cssText = 'width:920px;padding:16px;text-align:center';
document.body.append(stage);
let sequence = 0;
let light: MermaidRenderResult;
let dark: MermaidRenderResult;

async function measure(source: string) {
  stage.replaceChildren();
  const code = normalizeMermaidCode(source);
  const draw = (theme: MermaidTheme): Promise<MermaidRenderResult> =>
    renderMermaidDocument({
      id: 'mermaid-bench-' + ++sequence,
      code,
      theme,
      lightExport: true,
    });
  // Discard the initial import, layout initialization and first sanitizer load.
  light = await draw('light');
  if (light.errorMessage || !light.svg) return { error: light.errorMessage || 'Missing SVG' };
  const times = [];
  for (let i = 0; i < 21; i++) {
    const before = performance.now();
    light = await draw('light');
    times.push(performance.now() - before);
    if (light.errorMessage || !light.svg) return { error: light.errorMessage || 'Missing SVG' };
  }
  dark = await draw('dark');
  if (dark.errorMessage || !dark.svg) return { error: dark.errorMessage || 'Missing dark SVG' };
  const svg = show('light');
  const text = [...svg.querySelectorAll('text, foreignObject')].map((node) => node.textContent);
  const size = svg.getAttribute('viewBox');
  return {
    medianMs: times.sort((a, b) => a - b)[10],
    text,
    size,
    hasExport: Boolean(dark.lightExportSvg),
  };
}

function show(theme: MermaidTheme) {
  stage.style.width = '920px';
  stage.style.background = theme === 'light' ? 'white' : '#181a1e';
  stage.innerHTML = (theme === 'light' ? light : dark).svg;
  const svg = stage.querySelector('svg');
  if (!svg) throw new Error('Missing sanitized SVG');
  svg.style.display = 'block';
  svg.style.margin = 'auto';
  svg.style.height = 'auto';
  return svg;
}

async function exportImage() {
  stage.style.background = 'white';
  stage.innerHTML = dark.lightExportSvg ?? '';
  const svg = stage.querySelector('svg');
  if (!svg) throw new Error('Missing light export');
  stage.innerHTML = mermaidExportHtml(svg);
  await rasterizeMermaidSvgImages(stage);
  const image = stage.querySelector('img');
  if (!image) throw new Error('Missing export image');
  image.style.maxWidth = '680px';
  stage.style.width = '700px';
  await image.decode();
  return image.src;
}

Object.assign(window, { compareDiagrams: { samples, measure, show, exportImage } });

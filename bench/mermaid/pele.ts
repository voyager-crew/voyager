// Experiment for #1133. Keep the existing document, message protocol and sanitizer.
import { renderAsync } from 'pele/lazy';

import type { MermaidRenderRequest, MermaidRenderResult } from '@/pages/mermaidRenderer/protocol';
import { MERMAID_FONT_FAMILY, sanitizeMermaidSvg } from '@/pages/mermaidRenderer/sanitize';

const darkPalette = {
  bg: '#181a1e',
  fg: '#edf0f5',
  muted: '#b5bac4',
  line: '#c8ceda',
  surface: '#282d37',
  'surface-alt': '#343b49',
  border: '#a2aaba',
  accent: '#94bafe',
};

export async function renderMermaidDocument(
  request: MermaidRenderRequest,
): Promise<MermaidRenderResult> {
  const { id, code, theme, lightExport } = request;
  try {
    const result = await renderAsync(code, {
      idPrefix: id,
      fontFamily: MERMAID_FONT_FAMILY,
      links: false,
      images: false,
    });
    const light = await sanitizeMermaidSvg(result.svg);
    if (theme === 'light') {
      return { id, theme, svg: light, lightExportSvg: null, errorMessage: null };
    }
    const template = document.createElement('template');
    template.innerHTML = light;
    const svg = template.content.querySelector('svg');
    if (!svg) throw new Error('Missing SVG');
    for (const [name, color] of Object.entries(darkPalette)) {
      svg.style.setProperty('--pele-' + name, color);
    }
    return {
      id,
      theme,
      svg: svg.outerHTML,
      lightExportSvg: lightExport ? light : null,
      errorMessage: null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return { id, theme, svg: '', lightExportSvg: null, errorMessage: message.slice(0, 100) };
  }
}

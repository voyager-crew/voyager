import { renderAsync } from 'pele/lazy';

import { hasMermaidMath, loadMermaidMath } from './math';
import type { MermaidRenderRequest, MermaidRenderResult } from './protocol';
import { MERMAID_FONT_FAMILY, sanitizeMermaidSvg } from './sanitize';
import { applyPeleTheme } from './theme';

const MAX_ERROR_LENGTH = 100;

/** Runs only in the extension renderer document, never against the host DOM or its fonts. */
export async function renderMermaidDocument(
  request: MermaidRenderRequest,
): Promise<MermaidRenderResult> {
  let sanitized: string;
  try {
    // KaTeX failing to load leaves the formulas as TeX text rather than failing the diagram.
    const math = hasMermaidMath(request.code)
      ? await loadMermaidMath().catch(() => undefined)
      : undefined;
    // Pele loads only this diagram type's module and measures text in the
    // same generic font the sanitizer pins, so labels fit their shapes.
    const { svg } = await renderAsync(request.code, {
      idPrefix: request.id,
      fontFamily: MERMAID_FONT_FAMILY,
      // Model output may not navigate the page or make it fetch an image.
      links: false,
      images: false,
      // `$$…$$` labels become MathML in a foreignObject; without it they stay TeX text.
      math,
    });
    sanitized = await sanitizeMermaidSvg(svg);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return {
      id: request.id,
      svg: '',
      lightExportSvg: null,
      errorMessage:
        message.length > MAX_ERROR_LENGTH ? message.slice(0, MAX_ERROR_LENGTH) + '...' : message,
      theme: request.theme,
    };
  }

  // Colors are variables, so the light export copy is the same drawing with another palette.
  const lightExportSvg =
    request.lightExport && request.theme === 'dark'
      ? applyPeleTheme(sanitized, request.palette, 'light')
      : null;
  return {
    id: request.id,
    svg: applyPeleTheme(sanitized, request.palette, request.theme),
    lightExportSvg,
    errorMessage: null,
    theme: request.theme,
  };
}

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { renderMermaidDocument } from '../render';

// jsdom has no SVG layout.
beforeEach(() => {
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => ({ x: 0, y: 0, width: 80, height: 20 }),
  });
  Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', {
    configurable: true,
    value: () => 80,
  });
});

afterEach(() => {
  Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
  Reflect.deleteProperty(SVGElement.prototype, 'getComputedTextLength');
  document.body.replaceChildren();
});

const render = (code: string) =>
  renderMermaidDocument({ id: 'mermaid-untrusted', code, theme: 'light', lightExport: false });

/** Every selector of the diagram's stylesheets; keyframe steps select nothing. */
function selectorsOf(svg: string): string[] {
  const template = document.createElement('template');
  template.innerHTML = svg;
  const css = Array.from(template.content.querySelectorAll('style'), (style) => style.textContent)
    .join('\n')
    .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
  return Array.from(css.matchAll(/([^{}]+)\{[^{}]*\}/g), ([, selectors]) => selectors.split(','))
    .flat()
    .map((selector) => selector.trim());
}

// The fullscreen viewer shows the SVG in the page itself, where a rule that
// leaves the diagram restyles the conversation.
describe('diagram source that tries to leave its diagram', () => {
  it.each([
    ['themeCSS', '{"themeCSS": ":not(&){background:rgb(1,2,3) !important}"}'],
    ['themeCSS siblings', '{"themeCSS": "& ~ * {background:rgb(1,2,3) !important}"}'],
    ['fontFamily', '{"fontFamily": "x;a{b} :not(&){background:rgb(1,2,3) !important} c{d}"}'],
  ])('keeps %s rules inside the diagram', async (_, config) => {
    const { svg, errorMessage } = await render(
      `%%{init: ${config}}%%\nflowchart LR\n  Start --> Done`,
    );
    expect(errorMessage).toBeNull();
    expect(svg).toContain('Start');
    const selectors = selectorsOf(svg);
    expect(selectors.length).toBeGreaterThan(0);
    // The diagram itself or something inside it, never a sibling or the page.
    for (const selector of selectors) {
      expect(selector).toMatch(/^#mermaid-untrusted(?:$|\s*>|\s+[^~+\s])/);
    }
  });

  it('reports a gantt chart that excludes every day instead of looping forever', async () => {
    const { svg, errorMessage } = await render(
      'gantt\n  excludes monday,tuesday,wednesday,thursday,friday,saturday,sunday\n  Task :2025-01-01, 1d',
    );
    expect(svg).toBe('');
    expect(errorMessage).toContain('excludes');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '../../../catalog/sites';
import geminiManifest from '../../../catalog/sites/gemini/plugins/mermaid/plugin.json';
import { PluginScope } from '../../../runtime/pluginScope';
import type { PluginSettings } from '../../../types';
import type { PrimitiveContext, PrimitiveHandle } from '../../types';
import { type MermaidParams, mermaidPrimitive } from '../index';

const library = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock('pele/lazy', () => ({ renderAsync: library.render }));
vi.mock('@/pages/content/mermaid/isolatedRender', async () => ({
  renderInIsolatedDocument: async (
    request: import('@/pages/mermaidRenderer/protocol').MermaidRenderRequest,
  ) => ({
    kind: 'rendered',
    diagram: await (await import('@/pages/mermaidRenderer/render')).renderMermaidDocument(request),
  }),
}));

const SURFACE = { gemini: '#e8f0fe', classic: '#ececff', neutral: '#f3f3f3' } as const;
const adapter = requireBundledSiteAdapter('claude');
let scope: PluginScope;

function reply(): HTMLElement {
  const element = document.createElement('div');
  element.className = 'font-claude-message';
  element.innerHTML = '<pre><code class="language-mermaid"></code></pre>';
  element.querySelector('code')!.textContent = 'flowchart TD\n  A --> B';
  document.querySelector('main')!.append(element);
  return element;
}

async function activate(params: MermaidParams, settings: PluginSettings) {
  const context: PrimitiveContext = {
    doc: document,
    adapter,
    pluginId: 'test.mermaid',
    settings,
    setTargetCounter: () => {},
  };
  return (await mermaidPrimitive.activate(scope, { codeBlock: 'pre', ...params }, context)) as
    | PrimitiveHandle
    | undefined;
}

/** The node fill the drawn SVG pins, which tells the palettes apart. */
const surface = (element: Element) =>
  element
    .querySelector('.gv-diagram-panel')
    ?.shadowRoot?.querySelector<SVGSVGElement>('.diagram svg')
    ?.style.getPropertyValue('--pele-surface');

beforeEach(() => {
  library.render.mockReset();
  library.render.mockResolvedValue({ svg: '<svg><text>Diagram</text></svg>' });
  document.body.innerHTML = '<main></main>';
  scope = new PluginScope();
});

afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
});

describe('mermaid palette', () => {
  it('declares Gemini blue as the site palette of the Gemini plugin', () => {
    const params = geminiManifest.contributes.domOps[0].params;
    expect(mermaidPrimitive.validateParams(params)).toEqual({ success: true, data: params });
    expect(geminiManifest.contributes.settings.palette.default).toBe('site');
  });

  it('rejects a palette the renderer does not define', () => {
    expect(mermaidPrimitive.validateParams({ palette: 'rainbow' }).success).toBe(false);
    expect(mermaidPrimitive.validateParams({ palette: 'site' }).success).toBe(false);
  });

  it.each([
    ['the site palette when the setting follows the site', { palette: 'site' }, 'gemini'],
    ['the site palette when nothing is stored', {}, 'gemini'],
    ["the user's pick over the site's", { palette: 'classic' }, 'classic'],
  ] as const)('draws in %s', async (_, settings, palette) => {
    const element = reply();
    await activate({ palette: 'gemini' }, settings);
    await vi.waitFor(() => expect(surface(element)).toBe(SURFACE[palette]));
  });

  it('draws a site without its own palette in the neutral one', async () => {
    const element = reply();
    await activate({}, {});
    await vi.waitFor(() => expect(surface(element)).toBe(SURFACE.neutral));
  });

  it('redraws open diagrams when the setting changes, keeping the panel', async () => {
    const element = reply();
    const handle = await activate({ palette: 'gemini' }, { palette: 'site' });
    await vi.waitFor(() => expect(surface(element)).toBe(SURFACE.gemini));
    const panel = element.querySelector('.gv-diagram-panel');

    handle?.updateSettings?.({ palette: 'neutral' });
    await vi.waitFor(() => expect(surface(element)).toBe(SURFACE.neutral));
    handle?.updateSettings?.({ palette: 'site' });
    await vi.waitFor(() => expect(surface(element)).toBe(SURFACE.gemini));

    expect(element.querySelector('.gv-diagram-panel')).toBe(panel);
    expect(library.render).toHaveBeenCalledTimes(3);
  });
});

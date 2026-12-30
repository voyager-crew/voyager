// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo" }
import { expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '../catalog/sites';
import { DeclarativeEngine } from '../runtime/declarativeEngine';
import { BundledCatalogPluginSource } from './BundledCatalogPluginSource';

it('scales Enterprise headings and keeps nested emphasis at its parent size', async () => {
  const plugin = (await new BundledCatalogPluginSource().list()).find(
    (entry) => entry.id === 'voyager.gemini-enterprise-chat-font-size',
  )!;
  const engine = new DeclarativeEngine({
    doc: document,
    adapter: requireBundledSiteAdapter('gemini-enterprise'),
  });
  const host = document.body.appendChild(document.createElement('ucs-standalone-app'));
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<strong>Outside</strong><div class="markdown-document">
    <h1><strong>Title</strong></h1><h2>Subtitle</h2><h3>Section</h3>
    <p><strong style="font-size: 15px !important;"><em>Nested</em></strong><b>B</b><i>I</i></p>
    <p>Next</p><pre><code>Example</code></pre>
    <table><tbody><tr><td><strong>Cell</strong></td></tr></tbody></table>
    <span class="katex"><i>Variable</i></span></div>`;
  const style = (selector: string) => root.querySelector<HTMLElement>(selector)!.style;
  try {
    engine.mount(plugin, { fontSize: 80 });
    const queries = vi.spyOn(root, 'querySelectorAll');
    for (const percent of [80, 100, 140, 150]) {
      queries.mockClear();
      engine.updateSettings(plugin.id, { fontSize: percent });
      expect(queries.mock.calls.filter(([selector]) => selector === '*')).toHaveLength(1);
      for (const [selector, base] of [
        ['h1', 20],
        ['h2', 16],
        ['h3', 15],
        ['p', 15],
        ['td', 15],
      ] as const) {
        expect(style(selector).fontSize).toContain(`${(base * percent) / 100}px`);
      }
      expect(style('p').lineHeight).toContain('1.466666667');
      expect(style('p + p').marginBlockStart).toContain('0.533333333em');
      expect(style('pre').lineHeight).toBe('1.5');
      expect(style('code').lineHeight).toBe('inherit');
      expect(style('h3').lineHeight).toBe('1.466666667');
      for (const tag of ['h1 strong', 'p strong', 'em', 'p b', 'p i', 'td strong']) {
        expect(style(tag).fontSize).toBe('inherit');
        expect(style(tag).getPropertyPriority('font-size')).toBe('important');
      }
      expect(style('strong').fontSize).toBe('');
      expect(style('.katex i').fontSize).toBe('');
    }
    const added = root.querySelector('p')!.appendChild(document.createElement('strong'));
    engine.reapplyNow();
    expect(added.style.fontSize).toBe('inherit');
    await engine.unmount(plugin.id);
    expect(style('p strong').fontSize).toBe('15px');
    expect(style('p strong').getPropertyPriority('font-size')).toBe('important');
    expect(style('h1').fontSize).toBe('');
    expect(style('p').lineHeight).toBe('');
    expect(style('p + p').marginBlockStart).toBe('');
    expect(added.style.fontSize).toBe('');
  } finally {
    await engine.unmount(plugin.id);
    host.remove();
  }
});

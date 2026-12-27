// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo" }
import { expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '../catalog/sites';
import { DeclarativeEngine } from '../runtime/declarativeEngine';
import { diagnoseOps } from '../runtime/opDiagnostics';
import { querySiteElements } from '../runtime/openShadowRoots';
import { siteAdapterToData, validateSiteAdapterData } from '../sites/siteAdapterData';
import { BundledCatalogPluginSource } from './BundledCatalogPluginSource';

it('scopes a custom shadow host to its matching site and rejects arbitrary selectors', () => {
  const data = siteAdapterToData(requireBundledSiteAdapter('gemini-enterprise'));
  expect(validateSiteAdapterData({ ...data, openShadowHost: 'body, *' }).success).toBe(false);
  const parsed = validateSiteAdapterData({ ...data, id: 'example', openShadowHost: 'example-app' });
  if (!parsed.success) throw Error('Expected a custom shadow host');
  const host = document.body.appendChild(document.createElement('example-app'));
  try {
    host.attachShadow({ mode: 'open' }).innerHTML = '<p>Inside</p>';
    expect(querySiteElements(document, parsed.data, 'p')).toHaveLength(1);
    expect(
      querySiteElements(document, { ...parsed.data, matches: ['https://example.org/*'] }, 'p'),
    ).toHaveLength(0);
  } finally {
    host.remove();
  }
});

async function fontSizePlugin() {
  const plugin = (await new BundledCatalogPluginSource().list()).find(
    (entry) => entry.id === 'voyager.gemini-enterprise-chat-font-size',
  );
  if (!plugin) throw new Error('Missing Enterprise font size plugin');
  return plugin;
}

it('keeps ordinary site queries in the document even with an Enterprise app present', async () => {
  const plugin = await fontSizePlugin();
  const engine = new DeclarativeEngine({
    doc: document,
    adapter: requireBundledSiteAdapter('gemini'),
  });
  const app = document.body.appendChild(document.createElement('ucs-standalone-app'));
  const shadow = app.attachShadow({ mode: 'open' });
  const inside = shadow.appendChild(document.createElement('p'));
  const outside = document.body.appendChild(document.createElement('p'));
  inside.className = 'markdown-document';
  outside.className = 'markdown-document';
  const query = vi.spyOn(shadow, 'querySelectorAll');
  try {
    engine.mount(plugin, { fontSize: 120 });
    engine.reapplyNow();
    expect(outside.style.fontSize).toContain('18px');
    expect(inside.style.fontSize).toBe('');
    expect(query).not.toHaveBeenCalled();
  } finally {
    await engine.unmount(plugin.id);
    query.mockRestore();
    app.remove();
    outside.remove();
  }
});

it('styles nested Enterprise answers, follows new turns and releases the original size', async () => {
  const plugin = await fontSizePlugin();
  const adapter = requireBundledSiteAdapter('gemini-enterprise');
  const engine = new DeclarativeEngine({ doc: document, adapter });
  const app = document.body.appendChild(document.createElement('ucs-standalone-app'));
  const root = app.attachShadow({ mode: 'open' });
  const outside = document.body.appendChild(document.createElement('div'));
  outside.className = 'markdown-document';
  function answer() {
    const host = document.createElement('ucs-summary');
    const text = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('p'));
    text.className = 'markdown-document';
    text.style.fontSize = '13px';
    root.appendChild(host);
    return text;
  }
  const first = answer();
  try {
    engine.mount(plugin, { fontSize: 120 });
    expect(first.style.fontSize).toContain('18px');
    expect(outside.style.fontSize).toBe('');
    const next = answer();
    await vi.waitFor(() => expect(next.style.fontSize).toContain('18px'));
    const code = next.appendChild(document.createElement('code'));
    await vi.waitFor(() => expect(code.style.fontSize).toContain('18px'));
    code.remove();
    await vi.waitFor(() => expect(code.style.fontSize).toBe(''));
    expect(diagnoseOps(document, adapter, plugin)[0]?.count).toBe(2);
    // A framework can move a styled node out of the app without detaching
    // it from the document between observer callbacks.
    const parent = next.parentNode!;
    outside.append(next);
    engine.reapplyNow();
    expect(next.style.fontSize).toBe('13px');
    parent.appendChild(next);
    engine.reapplyNow();
    expect(next.style.fontSize).toContain('18px');
    engine.updateSettings(plugin.id, { fontSize: 100 });
    expect(first.style.fontSize).toContain('15px');
    await engine.unmount(plugin.id);
    expect(first.style.fontSize).toBe('13px');
    expect(next.style.fontSize).toBe('13px');
    const late = answer();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(late.style.fontSize).toBe('13px');
  } finally {
    await engine.unmount(plugin.id);
    app.remove();
    outside.remove();
  }
});

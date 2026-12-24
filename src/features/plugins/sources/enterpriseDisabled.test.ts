import { expect, it, vi } from 'vitest';

it('excludes suspended Enterprise support from registration and cached updates', async () => {
  vi.stubEnv('VITE_GEMINI_ENTERPRISE', 'off');
  vi.resetModules();
  try {
    const { SiteRegistry } = await import('../sites/registry');
    const { BundledCatalogPluginSource } = await import('./BundledCatalogPluginSource');
    const { pluginsToOriginPatterns } = await import('../runtime/siteRegistration');
    const { HostCatalogSource } = await import('../remote/HostCatalogSource');
    const registry = SiteRegistry.createDefault();
    const host = 'vertexaisearch.cloud.google.com';
    const origin = 'https://' + host + '/*';
    expect(registry.resolveByUrl(origin)).toBeNull();
    expect(registry.resolveByUrl('https://business.gemini.google/')?.id).toBe('gemini');
    const plugins = await new BundledCatalogPluginSource().list();
    expect(pluginsToOriginPatterns(plugins)).not.toContain(origin);
    const loadEntry = vi.fn();
    const remote = new HostCatalogSource({ enabled: true, loadEntry });
    expect(await remote.list({ host })).toEqual([]);
    expect(await remote.siteOverride({ host })).toBeNull();
    expect(loadEntry).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});

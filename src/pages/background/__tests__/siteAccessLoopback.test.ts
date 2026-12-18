import { beforeEach, describe, expect, it, vi } from 'vitest';

const syncStore: Record<string, unknown> = {};
const localStore: Record<string, unknown> = {};
const localRead = { fails: false };

vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: {
        get: vi.fn(async (key: string) => {
          if (localRead.fails) throw new Error('storage unavailable');
          return key in localStore ? { [key]: localStore[key] } : {};
        }),
      },
      sync: {
        get: vi.fn(async (defaults: Record<string, unknown>) => ({ ...defaults, ...syncStore })),
        set: vi.fn(async (items: Record<string, unknown>) => Object.assign(syncStore, items)),
      },
    },
    permissions: { contains: vi.fn(async () => false) },
    scripting: {
      getRegisteredContentScripts: vi.fn(async () => []),
      registerContentScripts: vi.fn(async () => {}),
      unregisterContentScripts: vi.fn(async () => {}),
    },
  },
}));

vi.mock('@/features/plugins/sources/defaultSources', () => ({
  listPluginManifests: vi.fn(async () => []),
}));

vi.mock('../enabledPlugins', () => ({ loadEnabledPlugins: vi.fn(async () => []) }));

describe('permission grants and the Prompt Manager custom websites', () => {
  beforeEach(() => {
    for (const key of Object.keys(syncStore)) delete syncStore[key];
    for (const key of Object.keys(localStore)) delete localStore[key];
    localRead.fails = false;
    chrome.runtime.getManifest = vi.fn((): chrome.runtime.Manifest => ({
      manifest_version: 3,
      name: 'Voyager',
      version: '0.0.0',
      host_permissions: ['https://gemini.google.com/*'],
    }));
  });

  it('does not add the Local Bridge loopback grant as a custom website', async () => {
    const { createSiteAccessRegistration } = await import('../siteAccessRegistration');
    const registration = createSiteAccessRegistration();

    await registration.permissionAdded(['http://127.0.0.1/*', 'https://example.com/*']);

    expect(syncStore.gvPromptCustomWebsites).toEqual(['example.com']);
  });

  it('keeps Voyager out of the Gemini figure sandbox that report export reads', async () => {
    const { createSiteAccessRegistration } = await import('../siteAccessRegistration');
    const registration = createSiteAccessRegistration();

    await registration.permissionAdded(['https://*.scf.usercontent.goog/*']);

    expect(syncStore.gvPromptCustomWebsites).toBeUndefined();
  });

  it('does not widen a site with a port that the popup is still saving', async () => {
    // The popup marked it before asking; its own write still waits for the storage lock.
    localStore.gvPendingCustomWebsites = {
      'example.org:3000': Date.now() + 60_000,
    };
    const { createSiteAccessRegistration } = await import('../siteAccessRegistration');
    const registration = createSiteAccessRegistration();

    await registration.permissionAdded(['https://*.example.org/*', 'http://*.example.org/*']);

    expect(syncStore.gvPromptCustomWebsites).toBeUndefined();
  });

  it('adds the site once the popup mark has lapsed', async () => {
    localStore.gvPendingCustomWebsites = { 'example.org:3000': Date.now() - 1 };
    const { createSiteAccessRegistration } = await import('../siteAccessRegistration');
    const registration = createSiteAccessRegistration();

    await registration.permissionAdded(['https://*.example.org/*']);

    expect(syncStore.gvPromptCustomWebsites).toEqual(['example.org']);
  });

  it('adds nothing when it cannot tell whether the popup is saving the site', async () => {
    localRead.fails = true;
    const { createSiteAccessRegistration } = await import('../siteAccessRegistration');
    const registration = createSiteAccessRegistration();

    await registration.permissionAdded(['https://*.example.org/*']);

    expect(syncStore.gvPromptCustomWebsites).toBeUndefined();
  });
});

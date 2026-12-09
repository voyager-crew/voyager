// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import {
  getNativeHandler,
  resetNativeHandlersForTests,
} from '@/features/plugins/runtime/nativeHandlers';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { registerBuiltinNativeHandlers } from '@/pages/content/pluginNativeRegistration';

import {
  FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
  GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
  NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
} from '../manifests';

const grantedOrigins = vi.hoisted(() => new Set<string>());
const registeredScripts = vi.hoisted(
  () => new Map<string, chrome.scripting.RegisteredContentScript>(),
);

vi.mock('webextension-polyfill', () => ({
  default: {
    permissions: {
      contains: vi.fn(async ({ origins }: { origins: string[] }) =>
        origins.every((origin) => grantedOrigins.has(origin)),
      ),
    },
    tabs: { sendMessage: vi.fn(async () => undefined) },
    storage: {
      sync: { get: vi.fn(async () => ({})) },
    },
  },
}));

vi.mock('@/features/plugins/sources/defaultSources', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/plugins/sources/defaultSources')>();
  const { BuiltinPluginSource } = await import('@/features/plugins/sources/BuiltinPluginSource');
  return {
    ...actual,
    listPluginManifests: () => actual.listPluginManifests([new BuiltinPluginSource()]),
  };
});

describe('Google AI Local Bridge content-script registration & activation', () => {
  let pluginState: Record<string, { enabled: boolean }>;

  beforeEach(() => {
    grantedOrigins.clear();
    registeredScripts.clear();
    resetNativeHandlersForTests();
    pluginState = {};
    vi.stubGlobal('chrome', {
      runtime: {
        id: 'test-ext',
        sendMessage: vi.fn(async () => undefined),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        getManifest: (): Partial<chrome.runtime.Manifest> => ({
          manifest_version: 3,
          host_permissions: ['https://gemini.google.com/*'],
          content_scripts: [
            {
              matches: ['https://gemini.google.com/*'],
              js: ['src/pages/content/index.tsx'],
              css: ['contentStyle.css'],
              run_at: 'document_idle',
            },
          ],
        }),
      },
      storage: {
        local: {
          get: vi.fn(async (defaults: object) => ({
            ...defaults,
            [StorageKeys.PLUGINS_STATE]: pluginState,
          })),
        },
        sync: {
          get: vi.fn(async (defaults: object) => ({
            ...defaults,
            [StorageKeys.PROMPT_CUSTOM_WEBSITES]: [],
          })),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      permissions: { onAdded: { addListener: vi.fn() }, onRemoved: { addListener: vi.fn() } },
      scripting: {
        registerContentScripts: vi.fn(
          async (scripts: chrome.scripting.RegisteredContentScript[]) => {
            for (const s of scripts) registeredScripts.set(s.id, s);
          },
        ),
        unregisterContentScripts: vi.fn(async ({ ids }: { ids: string[] }) => {
          for (const id of ids) registeredScripts.delete(id);
        }),
        getRegisteredContentScripts: vi.fn(async () => [...registeredScripts.values()]),
        executeScript: vi.fn(async () => []),
        insertCSS: vi.fn(async () => {}),
      },
      tabs: { query: vi.fn(async () => []) },
      declarativeContent: undefined,
    });
  });

  it('registers dynamic plugin content scripts for Flow, Flow Music, and NotebookLM upon host grant', async () => {
    const { createSiteAccessRegistration } =
      await import('@/pages/background/siteAccessRegistration');
    const siteAccess = createSiteAccessRegistration();

    pluginState = {
      [GEMINI_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true },
      [FLOW_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true },
      [FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true },
      [NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true },
    };

    const optionalOrigins = [
      'https://flow.google.com/*',
      'https://www.flowmusic.app/*',
      'https://flowmusic.app/*',
      'https://notebook.google.com/*',
      'https://notebooklm.google.com/*',
    ];
    for (const origin of optionalOrigins) grantedOrigins.add(origin);

    await siteAccess.permissionAdded(optionalOrigins);

    const reg = registeredScripts.get('gv-plugin-content-script');
    expect(reg).toBeDefined();
    expect(reg?.matches).toEqual([...optionalOrigins].sort());
    expect(reg?.matches).not.toContain('https://gemini.google.com/*');
  });

  it.each([
    ['https://gemini.google.com/app', GEMINI_LOCAL_BRIDGE_PLUGIN_ID, 'gemini-local-bridge'],
    ['https://flow.google.com/', FLOW_LOCAL_BRIDGE_PLUGIN_ID, 'flow-local-bridge'],
    ['https://www.flowmusic.app/', FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID, 'flowmusic-local-bridge'],
    ['https://flowmusic.app/', FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID, 'flowmusic-local-bridge'],
    ['https://notebook.google.com/', NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID, 'notebooklm-local-bridge'],
    [
      'https://notebooklm.google.com/',
      NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
      'notebooklm-local-bridge',
    ],
  ])('boots PluginHost and activates %s bridge cleanly', async (url, pluginId, scopeKey) => {
    const stopNative = registerBuiltinNativeHandlers();
    pluginState = { [pluginId]: { enabled: true } };

    const host = new PluginHost({
      url,
      sources: [new BuiltinPluginSource()],
      formFactor: async () => 'desktop',
      requestCatalogRefresh: () => {},
    });
    await host.start();
    await host.whenSettled();

    expect(getNativeHandler(pluginId)).toBeDefined();
    expect(host.getScopeLedgers()[pluginId]).toContain(scopeKey);

    host.stop();
    stopNative();
  });
});

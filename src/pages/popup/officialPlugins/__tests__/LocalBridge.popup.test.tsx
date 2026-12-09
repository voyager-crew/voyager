import React, { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/contexts/LanguageContext';
import { StorageKeys } from '@/core/types/common';
import { GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS } from '@/features/bridge/mediaOrigins';
import {
  AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID,
  FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
  GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
  NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
} from '@/features/plugins/builtin/googleAiLocalBridge/manifests';
import { OFFICIAL_PLUGIN_IDS } from '@/features/plugins/sites/featureOwners';
import { loadAllTranslations } from '@/utils/translations';

import Popup from '../../Popup';
import { AI_STUDIO, extensionApi, popupRows, resetPopupBrowser } from './popupHarness';

vi.mock('webextension-polyfill', async () => ({
  default: (await import('./popupHarness')).extensionApi,
}));
vi.mock('@/core/utils/browser', async (importOriginal) => {
  const { browserTarget } = await import('./popupHarness');
  return {
    ...(await importOriginal<typeof import('@/core/utils/browser')>()),
    isSafari: () => browserTarget.safari,
  };
});

function emitLocalStorageChange(changes: Record<string, unknown>): void {
  const payload = Object.fromEntries(
    Object.entries(changes).map(([key, newValue]) => [key, { newValue }]),
  );
  const removed = new Set(
    extensionApi.storage.onChanged.removeListener.mock.calls.map(([listener]) => listener),
  );
  for (const [listener] of extensionApi.storage.onChanged.addListener.mock.calls) {
    if (removed.has(listener)) continue;
    (listener as (changes: unknown, area: string) => void)(payload, 'local');
  }
}

describe('Local Bridge popup integration', () => {
  let container: HTMLDivElement;
  let root: Root;
  let local: Record<string, unknown>;
  let sync: Record<string, unknown>;

  beforeEach(() => {
    ({ local, sync } = resetPopupBrowser());
    vi.stubGlobal('chrome', {
      ...extensionApi,
      scripting: {
        registerContentScripts: vi.fn(async () => {}),
        unregisterContentScripts: vi.fn(async () => {}),
      },
    });
    const baseLocalSet = extensionApi.storage.local.set.getMockImplementation()!;
    extensionApi.storage.local.set.mockImplementation(
      (updates: Record<string, unknown>, callback?: unknown) => {
        const res = baseLocalSet(updates, callback);
        emitLocalStorageChange(updates);
        return res;
      },
    );
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const mount = async () => {
    await act(async () => {
      root.render(
        <LanguageProvider>
          <Popup />
        </LanguageProvider>,
      );
    });
  };

  it('lists Gemini · Local Bridge in Conversations, searches it by 本地桥/bridge, and shows ChatGptBridgeCard when enabled', async () => {
    await mount();
    const { row, toggle } = popupRows(container);

    const convCard = container.querySelector<HTMLElement>(
      '[data-plugin-topic="pluginsConversations"]',
    )!;
    const convIds = [...convCard.querySelectorAll<HTMLElement>('[data-official-plugin]')].map(
      (el) => el.dataset.officialPlugin,
    );
    expect(convIds.indexOf(GEMINI_LOCAL_BRIDGE_PLUGIN_ID)).toBe(
      convIds.indexOf(OFFICIAL_PLUGIN_IDS.geminiContextSync) + 1,
    );
    expect(toggle(GEMINI_LOCAL_BRIDGE_PLUGIN_ID).checked).toBe(false);
    expect(container.querySelector('[data-testid="chatgpt-bridge-card"]')).toBeNull();
    expect(container.querySelector('[data-testid="google-ai-bridge-card"]')).toBeNull();

    // Toggling on asks for nothing (Gemini is always granted), writes PLUGINS_STATE and reveals ChatGptBridgeCard.
    await act(async () => toggle(GEMINI_LOCAL_BRIDGE_PLUGIN_ID).click());
    expect(toggle(GEMINI_LOCAL_BRIDGE_PLUGIN_ID).checked).toBe(true);
    expect(extensionApi.storage.sync.set).not.toHaveBeenCalled();
    expect(extensionApi.permissions.request).not.toHaveBeenCalled();
    expect(
      (local[StorageKeys.PLUGINS_STATE] as Record<string, { enabled?: boolean }>)?.[
        GEMINI_LOCAL_BRIDGE_PLUGIN_ID
      ]?.enabled,
    ).toBe(true);
    expect(container.querySelector('[data-testid="chatgpt-bridge-card"]')).not.toBeNull();

    // Searching by "本地桥" or "bridge" finds the official row and hides the pairing card.
    for (const query of ['本地桥', 'bridge']) {
      await act(async () => root.unmount());
      root = createRoot(container);
      local[StorageKeys.GV_POPUP_SETTINGS_SEARCH_QUERY] = query;
      await mount();
      await act(async () => loadAllTranslations());
      expect(row(GEMINI_LOCAL_BRIDGE_PLUGIN_ID)).not.toBeNull();
      expect(container.querySelector('[data-testid="chatgpt-bridge-card"]')).toBeNull();
    }
  });

  it('offers video and audio downloads on the bridge card, and a refusal leaves the bridge on', async () => {
    local[StorageKeys.PLUGINS_STATE] = { [GEMINI_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true } };
    extensionApi.permissions.request.mockResolvedValue(false);
    await mount();
    await act(async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });

    const offer = container.querySelector<HTMLElement>('[data-testid="bridge-media-access"]');
    expect(offer).not.toBeNull();
    expect(extensionApi.permissions.request).not.toHaveBeenCalled();

    await act(async () => offer!.querySelector('button')!.click());
    expect(extensionApi.permissions.request).toHaveBeenCalledWith({
      origins: [...GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS],
    });
    expect(
      (local[StorageKeys.PLUGINS_STATE] as Record<string, { enabled?: boolean }>)?.[
        GEMINI_LOCAL_BRIDGE_PLUGIN_ID
      ]?.enabled,
    ).toBe(true);
    expect(container.querySelector('[data-testid="chatgpt-bridge-card"]')).not.toBeNull();

    // Once granted, the offer goes away.
    extensionApi.permissions.contains.mockResolvedValue(true);
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount();
    await act(async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(container.querySelector('[data-testid="bridge-media-access"]')).toBeNull();
  });

  it('keeps Gemini · Local Bridge and ChatGptBridgeCard off AI Studio', async () => {
    extensionApi.tabs.query.mockResolvedValue([{ id: 8, url: AI_STUDIO }]);
    local[StorageKeys.PLUGINS_STATE] = { [GEMINI_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true } };
    await mount();
    expect(popupRows(container).row(GEMINI_LOCAL_BRIDGE_PLUGIN_ID)).toBeNull();
    expect(container.querySelector('[data-testid="chatgpt-bridge-card"]')).toBeNull();
  });

  it("on AI Studio, switches AI Studio · Local Bridge, not Gemini's", async () => {
    extensionApi.tabs.query.mockResolvedValue([{ id: 8, url: AI_STUDIO }]);
    await mount();
    const { toggle } = popupRows(container);
    expect(toggle(AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID).checked).toBe(false);
    await act(async () => toggle(AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID).click());
    expect(toggle(AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID).checked).toBe(true);
    const state = local[StorageKeys.PLUGINS_STATE] as Record<string, { enabled?: boolean }>;
    expect(state[AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID]?.enabled).toBe(true);
    expect(state[GEMINI_LOCAL_BRIDGE_PLUGIN_ID]?.enabled).not.toBe(true);
    expect(extensionApi.permissions.request).not.toHaveBeenCalled();
  });

  it.each([
    [
      'https://flow.google.com/',
      FLOW_LOCAL_BRIDGE_PLUGIN_ID,
      'Google Flow · Local Bridge',
      'https://flow.google.com/*',
    ],
    [
      'https://www.flowmusic.app/',
      FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
      'Flow Music · Local Bridge',
      'https://www.flowmusic.app/*',
    ],
    [
      'https://notebook.google.com/',
      NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
      'NotebookLM · Local Bridge',
      'https://notebook.google.com/*',
    ],
  ] as const)(
    'on %s, lists %s in PluginManager, requests host access, and reveals ChatGptBridgeCard on toggle',
    async (url, pluginId, label, origin) => {
      extensionApi.tabs.query.mockResolvedValue([{ id: 12, url }]);
      await mount();

      expect(container.querySelector('[data-plugin-topic]')).toBeNull();
      expect(container.querySelector('[data-testid="chatgpt-bridge-card"]')).toBeNull();
      expect(container.querySelector('[data-testid="google-ai-bridge-card"]')).toBeNull();

      const switchInput = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
      expect(switchInput).not.toBeNull();
      expect(switchInput!.checked).toBe(false);

      await act(async () => {
        switchInput!.click();
        for (let i = 0; i < 6; i += 1) await Promise.resolve();
      });
      expect(extensionApi.permissions.request).toHaveBeenCalledWith({ origins: [origin] });
      expect(
        (local[StorageKeys.PLUGINS_STATE] as Record<string, { enabled?: boolean }>)?.[pluginId]
          ?.enabled,
      ).toBe(true);
      expect(switchInput!.checked).toBe(true);
      expect(container.querySelector('[data-testid="chatgpt-bridge-card"]')).not.toBeNull();
      expect(sync).toEqual({});
    },
  );
});

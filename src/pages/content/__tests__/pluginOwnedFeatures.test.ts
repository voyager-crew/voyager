import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { CleanupManager } from '@/core/utils/cleanupManager';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import type { LegacySettingsSource } from '@/features/plugins/runtime/legacySnapshotFeed';
import {
  type OfficialAdmissionController,
  createOfficialAdmission,
} from '@/features/plugins/runtime/officialAdmission';
import { OFFICIAL_PLUGIN_IDS } from '@/features/plugins/sites/featureOwners';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { BundledCatalogPluginSource } from '@/features/plugins/sources/BundledCatalogPluginSource';

import { createGeminiInputStartup } from '../inputStartup';
import {
  GEMINI_URL,
  AISTUDIO_URL,
  FORMULA_KEY,
  MASTER_KEY,
  LOCAL_FORMULA,
  storedLocalFormula,
  enable,
  host,
  kindOf,
  flush,
  liveLegacy,
} from './pluginOwnedFeaturesHarness';

const formula = vi.hoisted(() => ({ starts: 0, live: 0 }));

vi.mock('@/features/formulaCopy', () => ({
  activateFormulaCopy: (scope: { effect: (run: () => () => void, label: string) => void }) => {
    scope.effect(() => {
      formula.starts += 1;
      formula.live += 1;
      return () => {
        formula.live -= 1;
      };
    }, 'formula-copy');
  },
}));

beforeEach(() => {
  formula.starts = 0;
  formula.live = 0;
});

describe('Gemini formula copy owned by its official plugin', () => {
  it('keeps the official plugin off when the legacy switch is off, and runs the user’s local one', async () => {
    const admission = createOfficialAdmission();
    admission.admit('gemini', 'formulaCopy');
    const pluginHost = host(GEMINI_URL, admission, { [FORMULA_KEY]: false }, storedLocalFormula);
    await pluginHost.start();
    await flush();

    expect(formula.starts).toBe(1);
    expect(formula.live).toBe(1);
    expect(kindOf(pluginHost, LOCAL_FORMULA)).toBe('mounted');
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.geminiFormulaCopy)).toBe('ready');
    pluginHost.stop();
    expect(formula.live).toBe(0);
  });

  it('runs the official plugin once admitted when the legacy switch was never set, and keeps the local one waiting', async () => {
    const admission = createOfficialAdmission();
    admission.admit('gemini', 'formulaCopy');
    const pluginHost = host(GEMINI_URL, admission, {}, storedLocalFormula);
    await pluginHost.start();
    await flush();

    expect(formula.starts).toBe(1);
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.geminiFormulaCopy)).toBe('mounted');
    expect(kindOf(pluginHost, LOCAL_FORMULA)).toBe('blocked:conflict');
    pluginHost.stop();
    expect(formula.live).toBe(0);
  });
});

describe('AI Studio formula copy under the master switch', () => {
  function setMaster(value: boolean): void {
    (chrome.storage.sync.get as unknown as Mock).mockImplementation(
      async (defaults: Record<string, unknown>) => ({ ...defaults, [MASTER_KEY]: value }),
    );
  }

  function fireMaster(value: boolean): void {
    const listeners = (chrome.storage.onChanged.addListener as unknown as Mock).mock.calls;
    for (const [listener] of listeners) listener({ [MASTER_KEY]: { newValue: value } }, 'sync');
  }

  it('unmounts and remounts the official plugin as the switch goes off, on and off, writing nothing', async () => {
    enable();
    setMaster(false);
    const admission = createOfficialAdmission();
    // What initializeFeatures does on AI Studio with Voyager switched off.
    admission.admit('aistudio', 'formulaCopy');
    admission.close();
    expect(admission.stateOf(OFFICIAL_PLUGIN_IDS.aistudioFormulaCopy)).toBe('admitted');

    const pluginHost = host(AISTUDIO_URL, admission, {});
    await pluginHost.start();
    await flush();
    expect(formula.live).toBe(0);

    fireMaster(true);
    await flush();
    expect(formula.live).toBe(1);
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.aistudioFormulaCopy)).toBe('mounted');

    fireMaster(false);
    await flush();
    expect(formula.live).toBe(0);

    fireMaster(true);
    await flush();
    expect(formula.starts).toBe(2);
    expect(formula.live).toBe(1);

    // The formula switch, its format and every plugin choice are left as they were.
    expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    pluginHost.stop();
    expect(formula.live).toBe(0);
  });
});

describe('Gemini prompt history and input collapse owned by their official plugins', () => {
  const HISTORY_KEY = StorageKeys.PROMPT_HISTORY_ENABLED;
  const COLLAPSE_KEY = StorageKeys.INPUT_COLLAPSE_ENABLED;
  const WHEN_NOT_EMPTY_KEY = StorageKeys.INPUT_COLLAPSE_WHEN_NOT_EMPTY;
  const COLLAPSE_STYLE_ID = 'gemini-voyager-input-collapse';
  const historyTrigger = () => document.querySelector('.gv-ph-trigger') !== null;
  const collapseStyle = () => document.getElementById(COLLAPSE_STYLE_ID) !== null;

  beforeEach(() => {
    enable();
    document.body.replaceChildren();
    document.head.replaceChildren();
    // Prompt history reads the send key before it captures; every read answers "never stored".
    (chrome.storage.sync.get as unknown as Mock).mockImplementation(
      (_keys: unknown, callback?: (result: Record<string, unknown>) => void) => {
        callback?.({});
        return Promise.resolve({});
      },
    );
  });

  afterEach(() => {
    (chrome.storage.local.remove as unknown as Mock).mockClear();
  });

  function geminiHost(
    admission: OfficialAdmissionController,
    legacySettings: LegacySettingsSource,
  ) {
    return new PluginHost({
      url: GEMINI_URL,
      sources: [new BundledCatalogPluginSource(), new BuiltinPluginSource()],
      doc: document,
      admission,
      legacySettings,
      requestCatalogRefresh: () => {},
      isTopFrame: true,
    });
  }

  it('admits the history plugin and starts no native history', async () => {
    const admission = createOfficialAdmission();
    const cleanupManager = new CleanupManager();
    await createGeminiInputStartup(admission, cleanupManager).startPromptHistory();
    admission.close();

    expect(admission.stateOf(OFFICIAL_PLUGIN_IDS.geminiPromptHistory)).toBe('admitted');
    await flush();
    expect(historyTrigger()).toBe(false);
    // The native module never subscribed to its switch, so turning it on starts nothing here.
    expect(chrome.storage.onChanged.addListener).not.toHaveBeenCalled();

    const legacy = liveLegacy({ [HISTORY_KEY]: false });
    const pluginHost = geminiHost(admission, legacy.legacySettings);
    await pluginHost.start();
    await flush();
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.geminiPromptHistory)).toBe('ready');
    expect(historyTrigger()).toBe(false);

    legacy.fire({ [HISTORY_KEY]: true });
    await pluginHost.whenSettled();
    await flush();
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.geminiPromptHistory)).toBe('mounted');
    expect(historyTrigger()).toBe(true);

    legacy.fire({ [HISTORY_KEY]: false });
    await flush();
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.geminiPromptHistory)).toBe('ready');
    expect(historyTrigger()).toBe(false);
    // Turning it off removes no stored history.
    expect(chrome.storage.local.remove).not.toHaveBeenCalled();
    pluginHost.stop();
    cleanupManager.executeCleanups();
  });

  it('admits the collapse plugin and starts no native collapse', async () => {
    const admission = createOfficialAdmission();
    const cleanupManager = new CleanupManager();
    const startup = createGeminiInputStartup(admission, cleanupManager);
    await startup.startInputCollapse();
    admission.close();

    expect(admission.stateOf(OFFICIAL_PLUGIN_IDS.geminiInputCollapse)).toBe('admitted');
    // No session: the native module is not running. The one read keeps the
    // collapse-with-content value the public collapse API uses.
    expect(collapseStyle()).toBe(false);
    // The content script's router no longer turns collapse on: the plugin owns its switch.
    startup.handleStorageChange({ [COLLAPSE_KEY]: { newValue: true } }, 'sync');
    await flush();
    expect(collapseStyle()).toBe(false);

    const legacy = liveLegacy({ [COLLAPSE_KEY]: false });
    const pluginHost = geminiHost(admission, legacy.legacySettings);
    await pluginHost.start();
    await flush();
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.geminiInputCollapse)).toBe('ready');

    legacy.fire({ [COLLAPSE_KEY]: true });
    await pluginHost.whenSettled();
    await flush();
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.geminiInputCollapse)).toBe('mounted');
    expect(collapseStyle()).toBe(true);
    const style = document.getElementById(COLLAPSE_STYLE_ID);

    // The sub-switch lands in place: the running session is not restarted.
    legacy.fire({ [WHEN_NOT_EMPTY_KEY]: true });
    await flush();
    expect(document.getElementById(COLLAPSE_STYLE_ID)).toBe(style);

    legacy.fire({ [COLLAPSE_KEY]: false });
    await flush();
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.geminiInputCollapse)).toBe('ready');
    expect(collapseStyle()).toBe(false);
    pluginHost.stop();
    cleanupManager.executeCleanups();
  });
});

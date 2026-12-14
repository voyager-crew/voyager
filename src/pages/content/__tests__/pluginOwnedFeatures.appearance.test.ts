import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { CleanupManager } from '@/core/utils/cleanupManager';
import { LocalPluginSource } from '@/features/plugins/local/LocalPluginSource';
import type { LocalPluginRecordMap } from '@/features/plugins/local/localPluginStore';
import { validateLocalManifest } from '@/features/plugins/local/validateLocalManifest';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import {
  type OfficialAdmissionController,
  createOfficialAdmission,
} from '@/features/plugins/runtime/officialAdmission';
import { OFFICIAL_PLUGIN_IDS } from '@/features/plugins/sites/featureOwners';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { BundledCatalogPluginSource } from '@/features/plugins/sources/BundledCatalogPluginSource';
import type { LegacySettingSnapshot } from '@/features/plugins/storage/legacySettingBindings';

import { startGeminiChatAppearance } from '../appearanceStartup';
import {
  CODE_COLLAPSE_OWNER_ATTRIBUTE,
  LONG_CODE_BLOCK_MIN_LINES,
} from '../codeBlockCollapse/engine';
import { CODE_BLOCK_TOGGLE_CLASS } from '../codeBlockCollapse/toggle';
import { createGeminiRendererStartup } from '../rendererStartup';
import {
  GEMINI_URL,
  legacy,
  enable,
  kindOf,
  flush,
  liveLegacy,
} from './pluginOwnedFeaturesHarness';

/** A Gemini reply with one long code block, as the native collapse has always seen it. */
function geminiCodeReply(): HTMLElement {
  const reply = document.createElement('model-response');
  const code = Array.from({ length: LONG_CODE_BLOCK_MIN_LINES }, (_, i) => `line ${i}`).join('\n');
  reply.innerHTML =
    '<message-content><code-block><div class="code-block-decoration"><span>Python</span>' +
    '<div class="buttons"><button class="copy-button">Copy</button></div></div>' +
    `<pre><code data-test-id="code-content">${code}</code></pre></code-block></message-content>`;
  document.body.append(reply);
  return reply;
}

interface Stage3Plugin {
  readonly kind: string;
  readonly id: string;
  readonly switchKey: string;
  /** What the page shows while the plugin runs, where a unit test can see it. */
  readonly drawn?: () => boolean;
}

const pluginStyle = (id: string) => () =>
  document.querySelector(`style[data-gv-plugin="${id}"]`) !== null;
const codeToggle = () =>
  document.querySelector(`code-block .buttons .${CODE_BLOCK_TOGGLE_CLASS}`) !== null;

const STAGE3_PLUGINS: readonly Stage3Plugin[] = [
  {
    kind: 'sidebar width',
    id: OFFICIAL_PLUGIN_IDS.geminiSidebarWidth,
    switchKey: StorageKeys.SIDEBAR_WIDTH_ENABLED,
    drawn: () => document.getElementById('gv-sidebar-width-style') !== null,
  },
  {
    kind: 'auto-hide sidebar',
    id: OFFICIAL_PLUGIN_IDS.geminiSidebarAutoHide,
    switchKey: StorageKeys.GV_SIDEBAR_AUTO_HIDE,
  },
  {
    kind: 'fully hide sidebar',
    id: OFFICIAL_PLUGIN_IDS.geminiSidebarFullHide,
    switchKey: StorageKeys.GV_SIDEBAR_FULL_HIDE,
  },
  {
    kind: 'swipe sidebar',
    id: OFFICIAL_PLUGIN_IDS.geminiSidebarSwipe,
    switchKey: StorageKeys.GV_SIDEBAR_SWIPE,
  },
  {
    kind: 'chat font size',
    id: OFFICIAL_PLUGIN_IDS.geminiChatFontSize,
    switchKey: StorageKeys.CHAT_FONT_SIZE_ENABLED,
    drawn: pluginStyle(OFFICIAL_PLUGIN_IDS.geminiChatFontSize),
  },
  {
    kind: 'chat line height',
    id: OFFICIAL_PLUGIN_IDS.geminiChatLineHeight,
    switchKey: StorageKeys.CHAT_LINE_HEIGHT_ENABLED,
    drawn: pluginStyle(OFFICIAL_PLUGIN_IDS.geminiChatLineHeight),
  },
  {
    kind: 'chat width',
    id: OFFICIAL_PLUGIN_IDS.geminiChatWidth,
    switchKey: StorageKeys.CHAT_WIDTH_ENABLED,
    drawn: () => document.getElementById('gv-plugin-chat-width') !== null,
  },
  {
    kind: 'edit input width',
    id: OFFICIAL_PLUGIN_IDS.geminiEditInputWidth,
    switchKey: StorageKeys.EDIT_INPUT_WIDTH_ENABLED,
    drawn: () => document.getElementById('gv-plugin-edit-input-width') !== null,
  },
  {
    kind: 'userLatex',
    id: OFFICIAL_PLUGIN_IDS.geminiUserLatex,
    switchKey: StorageKeys.USER_LATEX_ENABLED,
  },
  {
    kind: 'codeCollapse',
    id: OFFICIAL_PLUGIN_IDS.geminiCodeCollapse,
    switchKey: StorageKeys.CODE_BLOCK_COLLAPSE_ENABLED,
    drawn: codeToggle,
  },
  {
    kind: 'WaveDrom',
    id: OFFICIAL_PLUGIN_IDS.geminiWaveDrom,
    switchKey: StorageKeys.WAVEDROM_ENABLED,
  },
  {
    kind: 'ECharts',
    id: OFFICIAL_PLUGIN_IDS.geminiECharts,
    switchKey: StorageKeys.ECHARTS_ENABLED,
  },
  {
    kind: 'Mermaid',
    id: OFFICIAL_PLUGIN_IDS.geminiMermaid,
    switchKey: StorageKeys.MERMAID_ENABLED,
  },
];

/** Every stage 3 switch off, as a user who turned them all off left it. */
const ALL_STAGE3_OFF: LegacySettingSnapshot = Object.fromEntries(
  STAGE3_PLUGINS.map(({ switchKey }) => [switchKey, false]),
);

describe('Gemini stage 3 features owned by their official plugins', () => {
  beforeEach(() => {
    enable();
    document.body.replaceChildren();
    document.head.replaceChildren();
  });

  /** The real Gemini start points, on the shipped owner table: they only admit. */
  async function admitAtStartPoints(admission: OfficialAdmissionController): Promise<void> {
    await startGeminiChatAppearance(admission);
    const renderers = createGeminiRendererStartup(admission, new CleanupManager());
    await renderers.startCodeBlockCollapse();
    await renderers.startRenderers();
    admission.close();
  }

  it.each(STAGE3_PLUGINS)(
    'keeps the official $kind plugin off when its legacy switch is false and mounts it live when turned on',
    async ({ id, switchKey, drawn }) => {
      geminiCodeReply();
      const admission = createOfficialAdmission();
      await admitAtStartPoints(admission);
      expect(admission.stateOf(id)).toBe('admitted');

      const legacy = liveLegacy(ALL_STAGE3_OFF);
      const pluginHost = new PluginHost({
        url: GEMINI_URL,
        sources: [new BundledCatalogPluginSource(), new BuiltinPluginSource()],
        doc: document,
        admission,
        legacySettings: legacy.legacySettings,
        requestCatalogRefresh: () => {},
        isTopFrame: true,
      });
      await pluginHost.start();
      await flush();
      expect(kindOf(pluginHost, id)).toBe('ready');
      expect(drawn?.() ?? false).toBe(false);

      legacy.fire({ [switchKey]: true });
      await pluginHost.whenSettled();
      await flush();
      expect(kindOf(pluginHost, id)).toBe('mounted');
      if (drawn) expect(drawn()).toBe(true);

      legacy.fire({ [switchKey]: false });
      await flush();
      expect(kindOf(pluginHost, id)).toBe('ready');
      if (drawn) expect(drawn()).toBe(false);
      pluginHost.stop();
    },
  );

  it('lets a local codeCollapse plugin run on Gemini Enterprise while the official one stays denied', async () => {
    const localCollapse = 'local.me.enterprise-collapse';
    const records: LocalPluginRecordMap = {
      [localCollapse]: {
        manifest: {
          id: localCollapse,
          name: 'My code collapse',
          version: '1.0.0',
          description: 'Fold long code blocks on Gemini Enterprise',
          author: 'me',
          category: 'productivity',
          license: 'MIT',
          engine: '>=1.8.0',
          tier: 'declarative',
          matches: ['https://business.gemini.google/*'],
          contributes: { domOps: [{ op: 'native', handler: 'codeCollapse', params: {} }] },
        },
        importedAt: 1,
        updatedAt: 1,
      },
    };
    // Import takes it now that the plugin owns code block collapse on Gemini.
    expect(validateLocalManifest(records[localCollapse].manifest).success).toBe(true);
    enable(localCollapse);
    geminiCodeReply();
    // Enterprise returns before every Gemini start point: nothing is admitted.
    const admission = createOfficialAdmission();
    admission.close();

    const pluginHost = new PluginHost({
      url: 'https://business.gemini.google/u/1/',
      sources: [
        new BundledCatalogPluginSource(),
        new BuiltinPluginSource(),
        new LocalPluginSource({ loadRecords: async () => records }),
      ],
      doc: document,
      admission,
      legacySettings: legacy({}),
      requestCatalogRefresh: () => {},
      isTopFrame: true,
    });
    await pluginHost.start();
    await flush();

    expect(admission.stateOf(OFFICIAL_PLUGIN_IDS.geminiCodeCollapse)).toBe('denied');
    expect(pluginHost.getStatuses().map((status) => status.id)).toEqual([
      OFFICIAL_PLUGIN_IDS.visualEffects,
      localCollapse,
    ]);
    expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.visualEffects)).not.toBe('mounted');
    expect(kindOf(pluginHost, localCollapse)).toBe('mounted');
    const block = document.querySelector('code-block')!;
    expect(block.getAttribute(CODE_COLLAPSE_OWNER_ATTRIBUTE)).not.toBeNull();
    expect(codeToggle()).toBe(true);

    pluginHost.stop();
    expect(codeToggle()).toBe(false);
  });

  /** A Gemini Enterprise user turn with one line of LaTeX. */
  function enterpriseUserLine(): HTMLElement {
    const turn = document.createElement('user-query');
    const line = document.createElement('p');
    line.textContent = 'Euler $e^{i\\pi}+1=0$';
    turn.append(line);
    document.body.append(turn);
    return line;
  }
  const userLatexClaim = () => document.querySelector('[data-user-latex-owner]') !== null;

  it.each([
    {
      handler: 'userLatex',
      officialId: OFFICIAL_PLUGIN_IDS.geminiUserLatex,
      drawn: userLatexClaim,
    },
    { handler: 'wavedrom', officialId: OFFICIAL_PLUGIN_IDS.geminiWaveDrom },
    { handler: 'echarts', officialId: OFFICIAL_PLUGIN_IDS.geminiECharts },
    { handler: 'mermaid', officialId: OFFICIAL_PLUGIN_IDS.geminiMermaid },
  ])(
    'lets a local $handler plugin run on Gemini Enterprise while the official one stays denied',
    async ({ handler, officialId, drawn }) => {
      const localId = `local.me.enterprise-${handler.toLowerCase()}`;
      const records: LocalPluginRecordMap = {
        [localId]: {
          manifest: {
            id: localId,
            name: `My ${handler}`,
            version: '1.0.0',
            description: `Run ${handler} on Gemini Enterprise`,
            author: 'me',
            category: 'productivity',
            license: 'MIT',
            engine: '>=1.8.0',
            tier: 'declarative',
            matches: ['https://business.gemini.google/*'],
            contributes: { domOps: [{ op: 'native', handler, params: {} }] },
          },
          importedAt: 1,
          updatedAt: 1,
        },
      };
      // Import takes it now that the plugin owns this feature on Gemini.
      expect(validateLocalManifest(records[localId].manifest).success).toBe(true);
      enable(localId);
      geminiCodeReply();
      enterpriseUserLine();
      // Enterprise returns before every Gemini start point: nothing is admitted.
      const admission = createOfficialAdmission();
      admission.close();

      const pluginHost = new PluginHost({
        url: 'https://business.gemini.google/u/1/',
        sources: [
          new BundledCatalogPluginSource(),
          new BuiltinPluginSource(),
          new LocalPluginSource({ loadRecords: async () => records }),
        ],
        doc: document,
        admission,
        legacySettings: legacy({}),
        requestCatalogRefresh: () => {},
        isTopFrame: true,
      });
      await pluginHost.start();
      await flush();

      expect(admission.stateOf(officialId)).toBe('denied');
      expect(pluginHost.getStatuses().map((status) => status.id)).toEqual([
        OFFICIAL_PLUGIN_IDS.visualEffects,
        localId,
      ]);
      expect(kindOf(pluginHost, OFFICIAL_PLUGIN_IDS.visualEffects)).not.toBe('mounted');
      expect(kindOf(pluginHost, localId)).toBe('mounted');
      if (drawn) expect(drawn()).toBe(true);

      pluginHost.stop();
      if (drawn) await vi.waitFor(() => expect(drawn()).toBe(false));
    },
  );
});

/**
 * Metadata registry for all Local Bridge sites (`chatgpt`, `gemini`, `flow`,
 * `flowmusic`, `notebooklm`, `aistudio`) sharing `127.0.0.1:47321`.
 */
import {
  BRIDGE_SITES,
  type BridgeSite,
  type OpName,
  type SwitchableMode,
  isBridgeSite,
} from '@/features/bridge/protocol';
import { CHATGPT_LOCAL_BRIDGE_PLUGIN_ID } from '@/features/plugins/builtin/chatgptLocalBridge/manifest';
import {
  AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID,
  FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
  GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
  NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
} from '@/features/plugins/builtin/googleAiLocalBridge/manifests';
import { isPluginEnabled } from '@/features/plugins/storage/pluginDefaults';

export type SitePolicyMode = 'remote-catalog' | 'bundled-with-remote-override';

export interface BridgeSiteMeta {
  readonly site: BridgeSite;
  readonly pluginId: string;
  readonly origin: string;
  readonly catalogHost: string;
  readonly hostPatterns: readonly string[];
  readonly hostnames: readonly string[];
  readonly policyMode: SitePolicyMode;
  readonly bundledAllow: readonly OpName[];
  /** Explicit `ensureMode` passed during `conversation.open` ready check; omitted lets the site own its default. */
  readonly defaultEnsureMode?: SwitchableMode;
  /** Whether Studio audio cards expose their download URL via a card menu `window.open`. */
  readonly supportsStudioAudioMenuCapture?: boolean;
}

export const BRIDGE_SITE_TABLE: Readonly<Record<BridgeSite, BridgeSiteMeta>> = {
  chatgpt: {
    site: 'chatgpt',
    pluginId: CHATGPT_LOCAL_BRIDGE_PLUGIN_ID,
    origin: 'https://chatgpt.com',
    catalogHost: 'chatgpt.com',
    hostPatterns: ['https://chatgpt.com/*'],
    hostnames: ['chatgpt.com'],
    policyMode: 'remote-catalog',
    bundledAllow: [],
    defaultEnsureMode: 'chat',
  },
  gemini: {
    site: 'gemini',
    pluginId: GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
    origin: 'https://gemini.google.com',
    catalogHost: 'gemini.google.com',
    hostPatterns: ['https://gemini.google.com/*'],
    hostnames: ['gemini.google.com'],
    policyMode: 'bundled-with-remote-override',
    defaultEnsureMode: 'chat',
    bundledAllow: [
      'conversation.open',
      'conversation.close',
      'conversation.ready',
      'model.inspect',
      'model.select',
      'tools.select',
      'composer.attach',
      'composer.send',
      'turns.waitReply',
      'turns.read',
      'files.download',
      'project.list',
      'project.open',
      'catalog.refresh',
    ],
  },
  flow: {
    site: 'flow',
    pluginId: FLOW_LOCAL_BRIDGE_PLUGIN_ID,
    origin: 'https://flow.google.com',
    catalogHost: 'flow.google.com',
    hostPatterns: ['https://flow.google.com/*'],
    hostnames: ['flow.google.com'],
    policyMode: 'bundled-with-remote-override',
    defaultEnsureMode: 'chat',
    bundledAllow: [
      'conversation.open',
      'conversation.close',
      'conversation.ready',
      'model.inspect',
      'model.select',
      'tools.select',
      'composer.attach',
      'composer.send',
      'turns.waitReply',
      'turns.read',
      'files.download',
      'project.list',
      'project.create',
      'project.open',
      'catalog.refresh',
    ],
  },
  flowmusic: {
    site: 'flowmusic',
    pluginId: FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
    origin: 'https://www.flowmusic.app',
    catalogHost: 'www.flowmusic.app',
    hostPatterns: ['https://www.flowmusic.app/*', 'https://flowmusic.app/*'],
    hostnames: ['www.flowmusic.app', 'flowmusic.app'],
    policyMode: 'bundled-with-remote-override',
    defaultEnsureMode: 'chat',
    bundledAllow: [
      'conversation.open',
      'conversation.close',
      'conversation.ready',
      'model.inspect',
      'model.select',
      'tools.select',
      'composer.attach',
      'composer.send',
      'turns.waitReply',
      'turns.read',
      'files.download',
      'catalog.refresh',
    ],
  },
  notebooklm: {
    site: 'notebooklm',
    pluginId: NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
    origin: 'https://notebook.google.com',
    catalogHost: 'notebook.google.com',
    hostPatterns: ['https://notebook.google.com/*', 'https://notebooklm.google.com/*'],
    hostnames: ['notebook.google.com', 'notebooklm.google.com'],
    policyMode: 'bundled-with-remote-override',
    defaultEnsureMode: 'chat',
    supportsStudioAudioMenuCapture: true,
    bundledAllow: [
      'conversation.open',
      'conversation.close',
      'conversation.ready',
      'tools.select',
      'composer.attach',
      'composer.send',
      'turns.waitReply',
      'turns.read',
      'files.download',
      'project.list',
      'project.create',
      'project.open',
      'project.upload',
      'catalog.refresh',
    ],
  },
  aistudio: {
    site: 'aistudio',
    pluginId: AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID,
    origin: 'https://aistudio.google.com',
    catalogHost: 'aistudio.google.com',
    hostPatterns: ['https://aistudio.google.com/*'],
    hostnames: ['aistudio.google.com'],
    policyMode: 'bundled-with-remote-override',
    defaultEnsureMode: 'chat',
    bundledAllow: [
      'conversation.open',
      'conversation.close',
      'conversation.ready',
      'model.inspect',
      'model.select',
      'tools.select',
      'composer.attach',
      'composer.send',
      'turns.waitReply',
      'turns.read',
      'files.download',
      'catalog.refresh',
    ],
  },
};

export const BRIDGE_SITE_METAS: readonly BridgeSiteMeta[] = BRIDGE_SITES.map(
  (site) => BRIDGE_SITE_TABLE[site],
);

export const BRIDGE_PLUGIN_IDS: readonly string[] = BRIDGE_SITE_METAS.map((meta) => meta.pluginId);

export function bridgeSiteMeta(site: BridgeSite): BridgeSiteMeta {
  return BRIDGE_SITE_TABLE[site];
}

export const DEFAULT_BRIDGE_SITE: BridgeSite = 'chatgpt';

export function resolveBridgeSite(site?: unknown): BridgeSite {
  return isBridgeSite(site) ? site : DEFAULT_BRIDGE_SITE;
}

export function bridgeSiteForHost(hostname: string): BridgeSite | null {
  const normalized = hostname.toLowerCase();
  return BRIDGE_SITE_METAS.find((meta) => meta.hostnames.includes(normalized))?.site ?? null;
}

export function bridgeSiteForUrl(url: string | undefined): BridgeSite | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.port) return null;
    return bridgeSiteForHost(parsed.hostname);
  } catch {
    return null;
  }
}

export function pluginStateEntries(
  raw: unknown,
): Record<string, { enabled?: unknown } | undefined> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, { enabled?: unknown } | undefined>)
    : {};
}

export function isBridgeSiteEnabledIn(rawState: unknown, site: BridgeSite): boolean {
  return isPluginEnabled(pluginStateEntries(rawState), BRIDGE_SITE_TABLE[site].pluginId);
}

export function anyBridgeSiteEnabledIn(rawState: unknown): boolean {
  const entries = pluginStateEntries(rawState);
  return BRIDGE_SITE_METAS.some((meta) => isPluginEnabled(entries, meta.pluginId));
}

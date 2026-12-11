import {
  type NativeHealthEntry,
  type NativeHealthFeature,
  type NativeHealthRoute,
  type NativeHealthStatus,
  parseNativeHealthEntries,
} from '@/core/gemini/nativeHealth';
import { type VoyagerBuildTarget, getVoyagerBuildTarget } from '@/core/utils/browser';
import { BUNDLED_SITE_ADAPTERS } from '@/features/plugins/catalog/sites';
import { matchesAnyPattern } from '@/features/plugins/sites/matchPattern';
import type {
  PluginSettingValue,
  PluginSettings,
  SettingsSchema,
  SiteId,
} from '@/features/plugins/types';
import { EFFECTIVE_PLUGIN_ENGINE_VERSION } from '@/features/plugins/verbs/contracts';

export const VOYAGER_DIAGNOSTICS_FORMAT = 'gemini-voyager.plugin-diagnostics.v2' as const;
export const VOYAGER_DIAGNOSTICS_FILENAME = 'voyager-diagnostics.json';

export type DiagnosticPluginSource =
  | 'builtin'
  | 'bundled-catalog'
  | 'host-catalog'
  | 'local'
  | 'marketplace'
  | 'unknown';

export type DiagnosticSite = SiteId | 'custom' | 'unknown';

/**
 * `enabled` and `settings` were derived in the popup from stored values, not
 * read from the page. Set on official plugins bound to legacy keys: the page
 * may run otherwise (it keeps the last number when a value is removed, and its
 * chat-width switch follows that page's own history of live changes), and the
 * page reports no effective state the popup could read instead.
 */
export const STORAGE_DERIVED_BASIS = 'storage-derived';

export interface DiagnosticPluginInput {
  enabled: boolean;
  id: string;
  source: DiagnosticPluginSource;
  version: string;
  settings?: PluginSettings;
  settingsSchema?: SettingsSchema;
  /** See {@link STORAGE_DERIVED_BASIS}; absent when the values are the plugin's own state. */
  basis?: typeof STORAGE_DERIVED_BASIS;
}

/** A free-text setting says only whether it holds anything, never what. */
export type DiagnosticSettingValue = PluginSettingValue | '<redacted>' | '<set>' | '<unset>';

export interface DiagnosticPlugin {
  enabled: boolean;
  /** Voyager's own plugins by id; anyone else's as `<source>.#<n>`, so its name stays here. */
  id: string;
  source: DiagnosticPluginSource;
  version: string;
  /** Empty for a plugin not shipped with Voyager: its keys and values are the person's own. */
  settings: Record<string, DiagnosticSettingValue>;
  /** How many settings a plugin not shipped with Voyager declares, in place of them. */
  settingCount?: number;
  basis?: typeof STORAGE_DERIVED_BASIS;
}

/** One Gemini anchor the active page could not find; see `core/gemini/nativeHealth.ts`. */
export interface DiagnosticNativeHealthEntry {
  feature: NativeHealthFeature;
  anchor: string;
  status: NativeHealthStatus;
  route: NativeHealthRoute;
  firstSeenAt: string;
  lastSeenAt: string;
  extensionVersion: string;
}

export interface VoyagerDiagnosticsPayload {
  format: typeof VOYAGER_DIAGNOSTICS_FORMAT;
  generatedAt: string;
  extension: {
    version: string;
    buildTarget: VoyagerBuildTarget;
  };
  environment: {
    browser: 'chrome' | 'edge' | 'firefox' | 'safari' | 'unknown';
    browserVersion: string | null;
    os: 'android' | 'chromeos' | 'ios' | 'linux' | 'macos' | 'windows' | 'unknown';
    activeSite: DiagnosticSite;
  };
  pluginEngine: {
    version: string;
  };
  /** Gemini anchors the active page could not find. Empty when healthy or not on Gemini. */
  nativeHealth: DiagnosticNativeHealthEntry[];
  plugins: {
    availableCount: number;
    /** Enabled plugins with their settings, by id. */
    items: DiagnosticPlugin[];
    /** Disabled plugins, ids only: an off switch explains many "broken" reports. */
    disabled: string[];
    /** Enabled plugins past the item limit. */
    omittedCount: number;
    /** Plugins left out because their id or version was unsafe to show. */
    redactedCount: number;
  };
  privacy: {
    redactedPluginSettingCount: number;
    omittedData: string[];
  };
}

export interface BuildVoyagerDiagnosticsOptions {
  activeUrl?: string;
  buildTarget?: VoyagerBuildTarget;
  extensionVersion?: string;
  nativeHealth?: readonly NativeHealthEntry[];
  now?: Date;
  platform?: string;
  plugins?: readonly DiagnosticPluginInput[];
  userAgent?: string;
}

export function diagnosticPluginSourceFromId(sourceId: string | undefined): DiagnosticPluginSource {
  switch (sourceId) {
    case 'builtin':
    case 'bundled-catalog':
    case 'host-catalog':
    case 'local':
    case 'marketplace':
      return sourceId;
    default:
      return 'unknown';
  }
}

const SENSITIVE_DIAGNOSTIC_TEXT_PATTERNS = [
  /https?:\/\//i,
  /(?:^|\s)[\w.+-]+@[\w.-]+\.[a-z]{2,}(?:\s|$)/i,
  /\/(?:Users|home)\/[^\s]+/i,
  /[a-z]:\\Users\\[^\s]+/i,
  /-----BEGIN [A-Z ]+PRIVATE KEY-----/,
  /\bBearer\s+\S+/i,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bAIza[A-Za-z0-9_-]{20,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bya29\.[A-Za-z0-9_-]{20,}\b/,
];

function shouldRedactDiagnosticText(value: string): boolean {
  return (
    value.length > 256 || SENSITIVE_DIAGNOSTIC_TEXT_PATTERNS.some((pattern) => pattern.test(value))
  );
}

function sanitizeSettingValue(
  value: unknown,
  type: SettingsSchema[string]['type'],
  options: SettingsSchema[string]['options'],
): DiagnosticSettingValue {
  if (type === 'boolean') return typeof value === 'boolean' ? value : '<redacted>';
  if (type === 'number') {
    return typeof value === 'number' && Number.isFinite(value) ? value : '<redacted>';
  }
  // Free text can be anything the person typed: an address, a name, a prompt.
  if (type === 'string') return typeof value === 'string' && value !== '' ? '<set>' : '<unset>';
  if (typeof value !== 'string' || shouldRedactDiagnosticText(value)) return '<redacted>';
  if (type === 'color' && !/^#[0-9a-f]{3,8}$/i.test(value)) return '<redacted>';
  if (type === 'select' && !options?.some((option) => option.value === value)) {
    return '<redacted>';
  }
  return value;
}

function sanitizePluginSettings(plugin: DiagnosticPluginInput): {
  settings: DiagnosticPlugin['settings'];
  redactedCount: number;
} {
  const settings: DiagnosticPlugin['settings'] = {};
  let redactedCount = 0;
  const schemaEntries = Object.entries(plugin.settingsSchema ?? {}).sort(([a], [b]) =>
    a.localeCompare(b),
  );

  for (const [key, field] of schemaEntries) {
    if (!/^[a-z][a-z0-9._-]{0,63}$/i.test(key) || shouldRedactDiagnosticText(key)) {
      redactedCount += 1;
      continue;
    }
    const currentValue = plugin.settings?.[key] ?? field.default;
    const value = sanitizeSettingValue(currentValue, field.type, field.options);
    settings[key] = value;
    if (value === '<redacted>') redactedCount += 1;
  }

  return { settings, redactedCount };
}

/** Plugins shipped with Voyager; any other source's ids, keys and options are the person's own. */
const VOYAGER_SOURCES: ReadonlySet<DiagnosticPluginSource> = new Set([
  'builtin',
  'bundled-catalog',
]);
const MAX_PLUGIN_ITEMS = 100;

function summarizePlugins(
  value: readonly DiagnosticPluginInput[] | undefined,
): Pick<VoyagerDiagnosticsPayload, 'plugins' | 'privacy'> {
  const plugins = value ?? [];
  let redactedPluginSettingCount = 0;
  const foreignIds = new Map<string, string>();
  const foreignCounts = new Map<DiagnosticPluginSource, number>();
  const foreignLabel = (id: string, source: DiagnosticPluginSource): string => {
    const known = foreignIds.get(id);
    if (known) return known;
    const n = (foreignCounts.get(source) ?? 0) + 1;
    foreignCounts.set(source, n);
    const label = `${source}.#${n}`;
    foreignIds.set(id, label);
    return label;
  };
  const safePlugins = plugins.flatMap((plugin): DiagnosticPlugin[] => {
    if (
      typeof plugin.enabled !== 'boolean' ||
      !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(plugin.id) ||
      shouldRedactDiagnosticText(plugin.id) ||
      !/^[a-z0-9][a-z0-9.+_-]{0,63}$/i.test(plugin.version)
    ) {
      return [];
    }
    const source = diagnosticPluginSourceFromId(plugin.source);
    const basis: Pick<DiagnosticPlugin, 'basis'> =
      plugin.basis === STORAGE_DERIVED_BASIS ? { basis: STORAGE_DERIVED_BASIS } : {};
    if (!VOYAGER_SOURCES.has(source)) {
      return [
        {
          id: foreignLabel(plugin.id, source),
          version: plugin.version,
          source,
          enabled: plugin.enabled,
          settings: {},
          settingCount: Object.keys(plugin.settingsSchema ?? {}).length,
          ...basis,
        },
      ];
    }
    const { settings, redactedCount } = sanitizePluginSettings(plugin);
    redactedPluginSettingCount += redactedCount;
    return [
      {
        id: plugin.id,
        version: plugin.version,
        source,
        enabled: plugin.enabled,
        settings,
        ...basis,
      },
    ];
  });
  const unique = Array.from(new Map(safePlugins.map((plugin) => [plugin.id, plugin])).values());
  const enabled = unique
    .filter((plugin) => plugin.enabled)
    .sort((a, b) => a.id.localeCompare(b.id));
  const items = enabled.slice(0, MAX_PLUGIN_ITEMS);

  return {
    plugins: {
      availableCount: plugins.length,
      items,
      disabled: unique
        .filter((plugin) => !plugin.enabled)
        .map((plugin) => plugin.id)
        .sort((a, b) => a.localeCompare(b)),
      omittedCount: enabled.length - items.length,
      redactedCount: plugins.length - safePlugins.length,
    },
    privacy: {
      redactedPluginSettingCount,
      omittedData: [
        'account-identifiers',
        'authentication-credentials',
        'conversation-content-and-urls',
        'folder-content',
        'private-marketplace-urls',
        'prompt-content',
        'undeclared-plugin-settings',
        'usage-caches',
      ],
    },
  };
}

function detectBrowser(userAgent: string): VoyagerDiagnosticsPayload['environment']['browser'] {
  if (/\bEdg(?:A|iOS)?\//i.test(userAgent)) return 'edge';
  if (/\bFirefox\//i.test(userAgent) || /\bFxiOS\//i.test(userAgent)) return 'firefox';
  if (/\b(?:Chrome|CriOS)\//i.test(userAgent)) return 'chrome';
  if (/\bSafari\//i.test(userAgent) && /\bVersion\//i.test(userAgent)) return 'safari';
  return 'unknown';
}

function detectBrowserVersion(userAgent: string): string | null {
  const browser = detectBrowser(userAgent);
  const patterns: Record<typeof browser, RegExp | null> = {
    chrome: /\b(?:Chrome|CriOS)\/([\d.]+)/i,
    edge: /\bEdg(?:A|iOS)?\/([\d.]+)/i,
    firefox: /\b(?:Firefox|FxiOS)\/([\d.]+)/i,
    safari: /\bVersion\/([\d.]+)/i,
    unknown: null,
  };
  return patterns[browser]?.exec(userAgent)?.[1] ?? null;
}

function detectOperatingSystem(
  userAgent: string,
  platform: string,
): VoyagerDiagnosticsPayload['environment']['os'] {
  const source = `${userAgent} ${platform}`;
  if (/Android/i.test(source)) return 'android';
  if (/CrOS/i.test(source)) return 'chromeos';
  if (/iPhone|iPad|iPod/i.test(source)) return 'ios';
  if (/Windows/i.test(source)) return 'windows';
  if (/Macintosh|MacIntel|Mac OS X/i.test(source)) return 'macos';
  if (/Linux/i.test(source)) return 'linux';
  return 'unknown';
}

function resolveDiagnosticSite(activeUrl: string): DiagnosticSite {
  if (!activeUrl) return 'unknown';
  // Remote site records must never supply identifiers in an exported diagnostic report.
  const bundledSite = BUNDLED_SITE_ADAPTERS.find((site) =>
    matchesAnyPattern(activeUrl, site.matches),
  );
  if (bundledSite) return bundledSite.id;
  try {
    const url = new URL(activeUrl);
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '');
    if (hostname === 'gemini.google.com') return 'gemini';
    if (hostname === 'aistudio.google.com') return 'aistudio';
    if (hostname === 'chatgpt.com' || hostname === 'chat.openai.com') return 'chatgpt';
    if (hostname === 'claude.ai') return 'claude';
    if (hostname === 'deepseek.com' || hostname.endsWith('.deepseek.com')) return 'deepseek';
    if (hostname === 'qwen.ai' || hostname.endsWith('.qwen.ai')) return 'qwen';
    if (hostname === 'kimi.com' || hostname.endsWith('.kimi.com')) return 'kimi';
    if (hostname === 'notebooklm.google.com') return 'notebooklm';
    if (hostname === 'midjourney.com' || hostname.endsWith('.midjourney.com')) {
      return 'midjourney';
    }
    if (hostname === 'grok.com' || (hostname === 'x.com' && url.pathname.startsWith('/i/grok'))) {
      return 'grok';
    }
    return url.protocol === 'http:' || url.protocol === 'https:' ? 'custom' : 'unknown';
  } catch {
    return 'unknown';
  }
}

function summarizeNativeHealth(value: readonly NativeHealthEntry[] | undefined) {
  return parseNativeHealthEntries(value ?? []).map((entry): DiagnosticNativeHealthEntry => ({
    ...entry,
    firstSeenAt: new Date(entry.firstSeenAt).toISOString(),
    lastSeenAt: new Date(entry.lastSeenAt).toISOString(),
  }));
}

function getExtensionVersion(): string {
  try {
    return chrome.runtime.getManifest().version;
  } catch {
    return 'unknown';
  }
}

export function buildVoyagerDiagnostics(
  options: BuildVoyagerDiagnosticsOptions = {},
): VoyagerDiagnosticsPayload {
  const userAgent =
    options.userAgent ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent);
  const platform = options.platform ?? (typeof navigator === 'undefined' ? '' : navigator.platform);
  const { plugins, privacy } = summarizePlugins(options.plugins);

  return {
    format: VOYAGER_DIAGNOSTICS_FORMAT,
    generatedAt: (options.now ?? new Date()).toISOString(),
    extension: {
      version: options.extensionVersion ?? getExtensionVersion(),
      buildTarget: options.buildTarget ?? getVoyagerBuildTarget(),
    },
    environment: {
      browser: detectBrowser(userAgent),
      browserVersion: detectBrowserVersion(userAgent),
      os: detectOperatingSystem(userAgent, platform),
      activeSite: resolveDiagnosticSite(options.activeUrl ?? ''),
    },
    pluginEngine: { version: EFFECTIVE_PLUGIN_ENGINE_VERSION },
    nativeHealth: summarizeNativeHealth(options.nativeHealth),
    plugins,
    privacy,
  };
}

export function serializeVoyagerDiagnostics(payload: VoyagerDiagnosticsPayload): string {
  return JSON.stringify(payload, null, 2);
}

export function formatVoyagerDiagnosticsMarkdown(payload: VoyagerDiagnosticsPayload): string {
  return `### Voyager diagnostics\n\n\`\`\`json\n${serializeVoyagerDiagnostics(payload)}\n\`\`\``;
}

export async function copyVoyagerDiagnosticsMarkdown(
  payload: VoyagerDiagnosticsPayload,
): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
  await navigator.clipboard.writeText(formatVoyagerDiagnosticsMarkdown(payload));
}

export function downloadVoyagerDiagnostics(payload: VoyagerDiagnosticsPayload): void {
  const blob = new Blob([serializeVoyagerDiagnostics(payload)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = VOYAGER_DIAGNOSTICS_FILENAME;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

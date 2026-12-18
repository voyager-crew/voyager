import { TextDecoder, TextEncoder } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS } from '@/features/bridge/mediaOrigins';

import manifestDev from '../../../../manifest.dev.json';
import manifestChrome from '../../../../manifest.json';

type ManifestPermissions = {
  action?: {
    default_icon?: Record<string, string>;
  };
  background?: {
    scripts?: string[];
  };
  permissions?: string[];
  optional_permissions?: string[];
  optional_host_permissions?: string[];
  content_scripts?: Array<{
    js?: string[];
    run_at?: string;
    world?: string;
  }>;
  browser_specific_settings?: {
    safari?: { strict_min_version?: string };
    gecko_android?: { strict_min_version?: string };
  };
};

let chromeManifest: ManifestPermissions;
let firefoxManifest: ManifestPermissions;
let safariManifest: ManifestPermissions;

const originalTextEncoder = globalThis.TextEncoder;
const originalTextDecoder = globalThis.TextDecoder;
const originalUint8Array = globalThis.Uint8Array;

beforeAll(async () => {
  // Vite's esbuild dependency requires the host-realm Uint8Array returned by
  // Node's encoder. jsdom's encoder comes from a different realm.
  Object.defineProperty(globalThis, 'TextEncoder', {
    value: TextEncoder,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'TextDecoder', {
    value: TextDecoder,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'Uint8Array', {
    value: new TextEncoder().encode('').constructor,
    configurable: true,
  });

  const [chromeConfig, firefoxConfig, safariConfig] = await Promise.all([
    import('../../../../vite.config.chrome'),
    import('../../../../vite.config.firefox'),
    import('../../../../vite.config.safari'),
  ]);
  chromeManifest = chromeConfig.chromeManifest as unknown as ManifestPermissions;
  firefoxManifest = firefoxConfig.firefoxManifest as unknown as ManifestPermissions;
  safariManifest = safariConfig.safariManifest as unknown as ManifestPermissions;
});

afterAll(() => {
  Object.defineProperty(globalThis, 'TextEncoder', {
    value: originalTextEncoder,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'TextDecoder', {
    value: originalTextDecoder,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'Uint8Array', {
    value: originalUint8Array,
    configurable: true,
  });
});

describe('manifest permissions', () => {
  it('declares every optional media relay permission on Chrome, development, Firefox and Safari', () => {
    for (const manifest of [manifestChrome, manifestDev, firefoxManifest, safariManifest]) {
      expect(manifest.optional_host_permissions).toEqual(
        expect.arrayContaining([...GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS]),
      );
    }
  });
  it('never makes a media relay host required, so an update asks no one for new access', () => {
    for (const manifest of [manifestChrome, manifestDev, firefoxManifest, safariManifest]) {
      for (const origin of GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS) {
        expect((manifest as { host_permissions?: string[] }).host_permissions ?? []).not.toContain(
          origin,
        );
      }
    }
  });
  it('keeps all-site access optional', () => {
    expect(manifestChrome.host_permissions).not.toContain('<all_urls>');
    // Deliberate addition: the local bridge reaches `voyager serve` on 127.0.0.1,
    // granted only from its pairing gesture (approved by the maintainer). Gemini's
    // figure sandbox is asked for by the first report export that needs it.
    expect(manifestChrome.optional_host_permissions).toEqual([
      'https://chatgpt.com/*',
      'https://flow.google.com/*',
      'https://www.flowmusic.app/*',
      'https://flowmusic.app/*',
      'https://notebook.google.com/*',
      'https://notebooklm.google.com/*',
      'https://*.scf.usercontent.goog/*',
      'https://*.googlevideo.com/*',
      'https://*.gvt1.com/*',
      'https://*.usercontent.google.com/*',
      'https://flow-content.google/*',
      'http://127.0.0.1/*',
      '<all_urls>',
    ]);
    expect(manifestDev.optional_host_permissions).toEqual(manifestChrome.optional_host_permissions);
  });

  it('asks for Gemini’s figure sandbox only when a report export needs it', () => {
    // A required grant would make an update stop Voyager until everyone approves it.
    for (const manifest of [manifestChrome, manifestDev]) {
      expect(manifest.host_permissions).not.toContain('https://*.scf.usercontent.goog/*');
      // The background registers the sandbox's responder after the grant; the manifest
      // keeps it in Gemini's own frames, where the top frame collects what it hands over.
      expect(manifest.content_scripts).toContainEqual(
        expect.objectContaining({
          matches: ['https://gemini.google.com/*', 'https://business.gemini.google/*'],
          js: ['src/pages/content/figureFrameResponderEntry.ts'],
          all_frames: true,
          match_origin_as_fallback: true,
          run_at: 'document_start',
        }),
      );
    }
  });

  it('keeps loopback access opt-in', () => {
    expect(manifestChrome.host_permissions).not.toContain('http://127.0.0.1/*');
    expect(firefoxManifest.optional_host_permissions).toContain('http://127.0.0.1/*');
    // Safari does not run the local bridge in v1.
    expect(safariManifest.optional_host_permissions).not.toContain('http://127.0.0.1/*');
    expect(safariManifest.optional_host_permissions).toContain('https://chatgpt.com/*');
  });

  it('keeps ChatGPT host access opt-in', () => {
    expect(manifestChrome.host_permissions).not.toContain('https://chatgpt.com/*');
    expect(manifestChrome.optional_host_permissions).toEqual(
      expect.arrayContaining(['https://chatgpt.com/*']),
    );
    expect(
      manifestChrome.content_scripts.some((entry) =>
        entry.matches.includes('https://chatgpt.com/*'),
      ),
    ).toBe(false);
  });

  it('keeps unlimitedStorage out of the shared manifest', () => {
    expect(manifestChrome.permissions).not.toContain('unlimitedStorage');
    expect(manifestChrome.optional_permissions).not.toContain('unlimitedStorage');
  });

  it('adds warning-free required unlimitedStorage to Chrome and Edge builds', () => {
    // Edge packages are generated from the Chrome build manifest.
    expect(chromeManifest.permissions).toContain('unlimitedStorage');
    expect(chromeManifest.optional_permissions).not.toContain('unlimitedStorage');
  });

  it('asks for userScripts on Chrome and Edge only', () => {
    // Edge packages are generated from the Chrome build manifest.
    expect(chromeManifest.permissions).toContain('userScripts');
    expect(manifestChrome.permissions).not.toContain('userScripts');
    expect(manifestDev.permissions).not.toContain('userScripts');
    for (const manifest of [firefoxManifest, safariManifest]) {
      expect(manifest.permissions).not.toContain('userScripts');
      expect(manifest.optional_permissions ?? []).not.toContain('userScripts');
    }
  });

  it('runs Chrome and Edge usage bridges as native MAIN-world scripts', () => {
    const scripts = chromeManifest.content_scripts?.filter((entry) => entry.world === 'MAIN') ?? [];
    expect(scripts.map((entry) => entry.js?.[0])).toEqual([
      'public/usage-observer.js',
      'public/gemini-session-channel.js',
      'public/gemini-network-observer.js',
    ]);
    expect(scripts.every((entry) => entry.js?.length === 1)).toBe(true);
    expect(scripts.every((entry) => entry.run_at === 'document_start')).toBe(true);
  });

  it('adds Safari native messaging without restoring WebExtension notifications', () => {
    expect(safariManifest.permissions).not.toContain('unlimitedStorage');
    expect(safariManifest.permissions).not.toContain('identity');
    expect(safariManifest.permissions).toContain('nativeMessaging');
    expect(safariManifest.optional_permissions).toContain('unlimitedStorage');
    expect(safariManifest.optional_permissions).not.toContain('notifications');
  });

  it('adds required unlimitedStorage to Firefox without making it optional', () => {
    expect(firefoxManifest.permissions).toContain('unlimitedStorage');
    expect(firefoxManifest.optional_permissions).not.toContain('unlimitedStorage');
  });

  it('declares Safari 15.4 as the Manifest V3 compatibility floor', () => {
    expect(safariManifest.browser_specific_settings?.safari?.strict_min_version).toBe('15.4');
  });

  it('declares Android support with optional host permission grants', () => {
    expect(firefoxManifest.browser_specific_settings?.gecko_android?.strict_min_version).toBe(
      '128.0',
    );
    expect(firefoxManifest.optional_host_permissions).toContain('https://chatgpt.com/*');
  });

  it('provides native-size Safari toolbar icons', () => {
    expect(safariManifest.action?.default_icon).toEqual({
      '16': 'icon-16-template.png',
      '19': 'icon-19-template.png',
      '32': 'icon-32-template.png',
      '38': 'icon-38-template.png',
    });
  });

  it('declares a Safari classic background entry', () => {
    expect(safariManifest.background).toEqual({
      scripts: ['src/pages/background/index.ts'],
    });
  });

  it('runs Safari page bridges as separate MAIN-world manifest scripts', () => {
    const scripts = safariManifest.content_scripts?.filter((entry) => entry.world === 'MAIN') ?? [];
    expect(scripts.map((entry) => entry.js?.[0])).toEqual([
      'public/usage-observer.js',
      'public/gemini-session-channel.js',
      'public/gemini-network-observer.js',
      'public/response-complete-observer.js',
      'public/prevent-auto-scroll.js',
      'public/katex-config.js',
    ]);
    expect(scripts.every((entry) => entry.js?.length === 1)).toBe(true);
    expect(scripts.every((entry) => entry.run_at === 'document_start')).toBe(true);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CheckedPluginReply } from '@/features/plugins/local/pluginReply';
import type { PluginManifest } from '@/features/plugins/types';

import { installReviewed } from '../installReviewed';

const mocks = vi.hoisted(() => ({
  contains: vi.fn<(access: { origins: string[] }) => Promise<boolean>>(),
  // Safari refuses a request made after the click's gesture, even for a grant it holds.
  request: vi.fn(async () => {
    throw new Error('Invalid call to permissions.request(). Must be called during a user gesture.');
  }),
  enableLocal: vi.fn(async () => 'enabled' as const),
  enableScripted: vi.fn(async () => 'enabled' as const),
}));

vi.mock('webextension-polyfill', () => ({
  default: {
    permissions: { contains: mocks.contains, request: mocks.request },
    runtime: { sendMessage: vi.fn().mockResolvedValue({ ok: true }) },
  },
}));

vi.mock('@/core/utils/browser', () => ({
  getVoyagerBuildTarget: () => 'safari',
  isFirefox: () => false,
  browserSupportsDynamicContentScriptRegistration: () => true,
  supportsDynamicContentScriptRegistration: () => true,
}));

vi.mock('@/features/plugins/local/localPluginImport', () => ({
  importLocalPlugin: vi.fn(async (raw: { manifest: PluginManifest }) => ({
    ok: true,
    manifest: raw.manifest,
  })),
}));

vi.mock('@/features/plugins/local/localPluginStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/plugins/local/localPluginStore')>()),
  loadLocalPluginRecords: vi.fn(async () => ({})),
  enableLocalPluginIfUnchanged: mocks.enableLocal,
}));

vi.mock('@/features/plugins/scripted/state', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/plugins/scripted/state')>()),
  enableScriptedIfUnchanged: mocks.enableScripted,
  scriptedReviewHash: vi.fn(async () => 'hash'),
}));

const CLAUDE = 'https://claude.ai/chat/1';

function creation(scripted: boolean, withFrame = false): PluginManifest {
  return {
    id: 'local.me.wide',
    name: 'Wide',
    version: '1.0.0',
    description: 'Wide Claude',
    author: 'Me',
    category: 'layout',
    license: 'MIT',
    engine: '>=1.0.0',
    tier: scripted ? 'scripted' : 'declarative',
    matches: withFrame
      ? ['https://claude.ai/*', 'https://*.frame.claudeusercontent.com/*']
      : ['https://claude.ai/*'],
    contributes: scripted ? { script: { source: 'void 0' } } : { styles: [{ css: 'a{}' }] },
  } as unknown as PluginManifest;
}

function reviewed(manifest: PluginManifest): Extract<CheckedPluginReply, { ok: true }> {
  return { ok: true, manifest, raw: { manifest }, installed: null } as unknown as Extract<
    CheckedPluginReply,
    { ok: true }
  >;
}

describe('turning a creation on in Safari after the panel imported it', () => {
  beforeEach(() => {
    mocks.contains.mockReset();
    mocks.request.mockClear();
    mocks.enableLocal.mockClear();
    mocks.enableScripted.mockClear();
  });

  it.each([
    ['a declarative', false],
    ['a scripted', true],
  ])('turns %s creation on with the page access Safari already holds', async (_, scripted) => {
    mocks.contains.mockResolvedValue(true);

    const outcome = await installReviewed(reviewed(creation(scripted)), CLAUDE);

    expect(outcome).toMatchObject({ kind: 'installed', enabled: true });
    expect(mocks.request).not.toHaveBeenCalled();
    expect(scripted ? mocks.enableScripted : mocks.enableLocal).toHaveBeenCalled();
  });

  it.each([
    ['a declarative', false],
    ['a scripted', true],
  ])(
    'leaves %s creation off for a later click to ask when access was revoked',
    async (_, scripted) => {
      mocks.contains.mockResolvedValue(false);

      const outcome = await installReviewed(reviewed(creation(scripted)), CLAUDE);

      expect(outcome).toMatchObject({ kind: 'installed', enabled: false });
      expect(mocks.request).not.toHaveBeenCalled();
      expect(mocks.enableScripted).not.toHaveBeenCalled();
      expect(mocks.enableLocal).not.toHaveBeenCalled();
    },
  );

  it('hands missing access to the popup when the panel can', async () => {
    mocks.contains.mockResolvedValue(false);
    const askElsewhere = vi.fn();
    const manifest = creation(false);

    await installReviewed(reviewed(manifest), CLAUDE, askElsewhere);

    expect(askElsewhere).toHaveBeenCalledExactlyOnceWith(manifest);
  });

  it.each([true, false])(
    'with the Claude page held but not its artifact frame, turns on: %s when the page is held',
    async (pageHeld) => {
      mocks.contains.mockImplementation(async ({ origins }) =>
        pageHeld ? origins.every((origin) => origin === 'https://claude.ai/*') : false,
      );

      const outcome = await installReviewed(reviewed(creation(false, true)), CLAUDE);

      expect(outcome).toMatchObject({ kind: 'installed', enabled: pageHeld });
      expect(mocks.request).not.toHaveBeenCalled();
    },
  );
});

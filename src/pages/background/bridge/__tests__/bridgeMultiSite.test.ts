import { describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import {
  BRIDGE_SITES,
  type BridgeSite,
  type OpName,
  type ValidatedBridgeTask,
} from '@/features/bridge/protocol';
import { GEMINI_LOCAL_BRIDGE_PLUGIN_ID } from '@/features/plugins/builtin/googleAiLocalBridge/manifests';

import { POLICY_MAX_AGE_MS, createBridgePolicy, evaluateSiteBridgePolicy } from '../bridgePolicy';
import { buildPollCapabilities } from '../bridgePollCapabilities';
import {
  BRIDGE_SITE_TABLE,
  bridgeSiteForHost,
  bridgeSiteForUrl,
  bridgeSiteMeta,
  resolveBridgeSite,
} from '../bridgeSites';
import { conversationUrl, isBridgeContentSender, senderIsHolder } from '../bridgeTabs';
import { contentSender, testArea } from './bridgeTestKit';
import { setup as setupDispatcher, task as makeTask } from './dispatcherTestKit';
import { PAIRING, json, setup as setupOwner } from './ownerTestKit';

function siteSender(tabId: number, url: string, documentId?: string): chrome.runtime.MessageSender {
  return {
    id: chrome.runtime.id,
    frameId: 0,
    tab: { id: tabId, url } as chrome.tabs.Tab,
    url,
    ...(documentId ? { documentId } : {}),
  } as chrome.runtime.MessageSender;
}

describe('bridgeSites metadata registry', () => {
  it('defines metadata for all 5 bridge sites and resolves defaults safely', () => {
    for (const site of BRIDGE_SITES) {
      expect(BRIDGE_SITE_TABLE[site].site).toBe(site);
      expect(bridgeSiteMeta(site).defaultEnsureMode).toBe('chat');
      expect(bridgeSiteMeta(site).hostPatterns.length).toBeGreaterThan(0);
    }
    expect(resolveBridgeSite(undefined)).toBe('chatgpt');
    expect(resolveBridgeSite('gemini')).toBe('gemini');
    expect(bridgeSiteForHost('chatgpt.com')).toBe('chatgpt');
    expect(bridgeSiteForHost('gemini.google.com')).toBe('gemini');
    expect(bridgeSiteForHost('flow.google.com')).toBe('flow');
    expect(bridgeSiteForHost('www.flowmusic.app')).toBe('flowmusic');
    expect(bridgeSiteForHost('flowmusic.app')).toBe('flowmusic');
    expect(bridgeSiteForHost('notebook.google.com')).toBe('notebooklm');
    expect(bridgeSiteForHost('notebooklm.google.com')).toBe('notebooklm');
    expect(bridgeSiteForUrl('https://gemini.google.com/app/abc')).toBe('gemini');
    expect(bridgeSiteForUrl('https://flow.google.com/project/p1')).toBe('flow');
    expect(bridgeSiteForUrl('https://example.com/')).toBeNull();
    expect(bridgeSiteForUrl('https://aistudio.google.com/prompts/new_chat')).toBe('aistudio');
    expect(bridgeSiteMeta('aistudio').bundledAllow).not.toContain('project.list');
  });
});

describe('bridgeTabs multi-site routing & sender checks', () => {
  it('builds URLs across chatgpt, gemini, flow, flowmusic, and notebooklm', () => {
    expect(conversationUrl({ site: 'chatgpt', new: true })).toBe('https://chatgpt.com/');
    expect(conversationUrl({ site: 'chatgpt', conversationId: 'c1', projectId: 'p1' })).toBe(
      'https://chatgpt.com/g/p1/c/c1',
    );
    expect(conversationUrl({ site: 'gemini', new: true })).toBe('https://gemini.google.com/app');
    expect(conversationUrl({ site: 'gemini', conversationId: 'g1' })).toBe(
      'https://gemini.google.com/app/g1',
    );
    expect(conversationUrl({ site: 'gemini', new: true, gemId: 'gem9' })).toBe(
      'https://gemini.google.com/gem/gem9',
    );
    expect(conversationUrl({ site: 'gemini', conversationId: 'c2', gemId: 'gem9' })).toBe(
      'https://gemini.google.com/gem/gem9/c2',
    );
    expect(conversationUrl({ site: 'gemini', new: true, projectId: 'nb1' })).toBe(
      'https://gemini.google.com/notebook/nb1',
    );
    expect(conversationUrl({ site: 'flow', new: true })).toBe('https://flow.google.com/');
    expect(conversationUrl({ site: 'flow', new: true, projectId: 'fp1' })).toBe(
      'https://flow.google.com/project/fp1',
    );
    expect(conversationUrl({ site: 'flowmusic', new: true })).toBe('https://www.flowmusic.app/');
    expect(conversationUrl({ site: 'flowmusic', conversationId: 'track-1' })).toBe(
      'https://www.flowmusic.app/session/track-1',
    );
    expect(conversationUrl({ site: 'notebooklm', new: true })).toBe('https://notebook.google.com/');
    expect(conversationUrl({ site: 'notebooklm', new: true, notebookId: 'nb-7' })).toBe(
      'https://notebook.google.com/notebook/nb-7',
    );
  });

  it('opens a new AI Studio chat with its model in the URL, and a saved prompt by id', () => {
    expect(conversationUrl({ site: 'aistudio', new: true, model: 'lyria-3.5' })).toBe(
      'https://aistudio.google.com/prompts/new_chat?model=lyria-3.5',
    );
    expect(conversationUrl({ site: 'aistudio', new: true })).toBe(
      'https://aistudio.google.com/prompts/new_chat',
    );
    expect(
      conversationUrl({ site: 'aistudio', conversationId: '11XVTPnE30jhqOL4MF9fogEyHKkw4_nES' }),
    ).toBe('https://aistudio.google.com/prompts/11XVTPnE30jhqOL4MF9fogEyHKkw4_nES');
  });

  it('rejects senders from a mismatched bridge site', () => {
    const geminiSender = siteSender(10, 'https://gemini.google.com/app/123', 'DOC-1');
    const chatgptSender = contentSender(10, 'DOC-1');
    expect(isBridgeContentSender(geminiSender, 'gemini')).toBe(true);
    expect(isBridgeContentSender(geminiSender, 'chatgpt')).toBe(false);
    expect(isBridgeContentSender(chatgptSender, 'gemini')).toBe(false);

    const holder = { tabId: 10, docNonce: 'nonce-1', documentId: 'DOC-1' };
    expect(senderIsHolder(geminiSender, 'nonce-1', holder, 'gemini')).toBe(true);
    expect(senderIsHolder(chatgptSender, 'nonce-1', holder, 'gemini')).toBe(false);
  });
});

describe('bridgePolicy multi-site evaluation', () => {
  it('uses bundled ops fallback for Google AI sites when catalog cache is missing', async () => {
    const meta = BRIDGE_SITE_TABLE.gemini;
    const verdict = evaluateSiteBridgePolicy(meta, null, '2.1.0', null, 100).verdict;
    expect(verdict).toMatchObject({
      state: 'allowed',
      source: 'packaged',
      allow: meta.bundledAllow,
    });

    const local = testArea({
      [StorageKeys.PLUGINS_STATE]: { [GEMINI_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true } },
    });
    const policy = createBridgePolicy({
      local,
      extensionVersion: '2.1.0',
      loadEntry: async () => null,
      packaged: null,
      loadSiteEntry: async () => null,
      refreshCatalog: async () => {},
      hasOrigin: async (pattern) =>
        pattern === 'https://gemini.google.com/*' || pattern === 'http://127.0.0.1/*',
      loadOnlineUpdatesEnabled: async () => true,
    });
    expect(await policy.checkOp('tools.select', 'gemini')).toBeNull();
    expect(await policy.checkOp('project.upload', 'gemini')).toMatchObject({
      code: 'policy-denied',
    });
  });

  it("fails closed on a rejected site's first published policy rather than enabling bundled ops", () => {
    const meta = BRIDGE_SITE_TABLE.gemini;
    const entry = {
      host: meta.catalogHost,
      status: 'ok' as const,
      manifests: [],
      fetchedAt: 100,
      lastAttemptAt: 100,
      failureCount: 0,
      extensionVersion: '2.1.0',
      rejectedBridgeRevision: 42,
    };
    const rejected = evaluateSiteBridgePolicy(meta, entry, '2.1.0', null, 100);
    expect(rejected.verdict).toMatchObject({ state: 'denied', code: 'policy-denied' });
    expect(rejected.nextHighWater).toEqual({ revision: 42, allow: [] });
    expect(
      evaluateSiteBridgePolicy(meta, null, '2.1.0', rejected.nextHighWater!, 100).verdict,
    ).toMatchObject({ state: 'denied' });
  });

  it('applies remote bridge policy override for Google AI sites when cached', async () => {
    const makeEntry = (allow: readonly OpName[]) => ({
      host: 'flow.google.com',
      status: 'ok' as const,
      manifests: [],
      fetchedAt: 100,
      lastAttemptAt: 100,
      failureCount: 0,
      extensionVersion: '2.1.0',
      site: {
        id: 'flow',
        label: 'Flow',
        matches: ['https://flow.google.com/*'],
        selectors: {},
        capabilities: [],
        theme: { hostSelector: 'html', lightSelector: 'html', darkSelector: 'html' },
        catalogRevision: 42,
        bridge: { format: 1 as const, allow: [...allow] },
      },
    });
    expect(
      evaluateSiteBridgePolicy(BRIDGE_SITE_TABLE.flow, makeEntry([]), '2.1.0', null, 100).verdict,
    ).toMatchObject({
      state: 'denied',
      code: 'policy-denied',
      revision: 42,
    });
    expect(
      evaluateSiteBridgePolicy(
        BRIDGE_SITE_TABLE.flow,
        makeEntry(['composer.send']),
        '2.1.0',
        null,
        100,
      ).verdict,
    ).toMatchObject({
      state: 'allowed',
      source: 'remote',
      revision: 42,
      allow: ['composer.send'],
    });
    const meta = BRIDGE_SITE_TABLE.flow;
    const allowed = makeEntry(['composer.send']);
    const prior = { revision: 43, allow: ['composer.send'] as const };
    expect(
      evaluateSiteBridgePolicy(meta, allowed, '2.1.0', null, 101 + POLICY_MAX_AGE_MS).verdict,
    ).toMatchObject({ code: 'policy-stale' });
    expect(evaluateSiteBridgePolicy(meta, allowed, '2.1.0', prior, 100).verdict).toMatchObject({
      code: 'policy-stale',
    });
    expect(evaluateSiteBridgePolicy(meta, null, '2.1.0', prior, 100).verdict).toMatchObject({
      code: 'policy-stale',
    });
    expect(
      evaluateSiteBridgePolicy(meta, { ...allowed, revoked: [meta.pluginId] }, '2.1.0', null, 100)
        .verdict,
    ).toMatchObject({ code: 'policy-denied' });
    const noPolicy = { ...allowed, site: { ...allowed.site, bridge: undefined } };
    expect(evaluateSiteBridgePolicy(meta, noPolicy, '2.1.0', null, 100).verdict).toMatchObject({
      source: 'packaged',
    });
    expect(
      evaluateSiteBridgePolicy(meta, noPolicy, '2.1.0', { revision: 42, allow: [] }, 100).verdict,
    ).toMatchObject({ code: 'policy-denied' });
    const gemini = BRIDGE_SITE_TABLE.gemini;
    const geminiEntry = {
      ...allowed,
      host: gemini.catalogHost,
      site: { ...allowed.site, id: 'gemini', matches: [...gemini.hostPatterns] },
    };
    expect(evaluateSiteBridgePolicy(gemini, geminiEntry, '2.1.0', null, 100).verdict).toMatchObject(
      { source: 'remote', allow: ['composer.send'] },
    );
    expect(
      evaluateSiteBridgePolicy(
        gemini,
        { ...geminiEntry, site: { ...geminiEntry.site, bridge: { format: 1, allow: [] } } },
        '2.1.0',
        null,
        100,
      ).verdict,
    ).toMatchObject({ code: 'policy-denied' });
    const local = testArea({});
    const policy = createBridgePolicy({
      local,
      extensionVersion: '2.1.0',
      packaged: null,
      loadEntry: async () => null,
      loadSiteEntry: async (host) => (host === gemini.catalogHost ? geminiEntry : null),
      refreshCatalog: async () => {},
      hasOrigin: async () => true,
      loadOnlineUpdatesEnabled: async () => true,
      now: () => 100,
    });
    await policy.status();
    expect(local.values[`${StorageKeys.BRIDGE_SITE_POLICY_HIGH_WATER_PREFIX}gemini`]).toEqual({
      revision: 42,
      allow: ['composer.send'],
    });
    expect(local.values[StorageKeys.BRIDGE_POLICY_HIGH_WATER]).toBeUndefined();
  });
});

describe('bridgeOwner & dispatcher multi-site polling and dispatch', () => {
  it('polls when only Gemini bridge is enabled and reports all 5 sites', async () => {
    const t = setupOwner({
      local: {
        [StorageKeys.BRIDGE_PAIRING]: PAIRING,
        [StorageKeys.PLUGINS_STATE]: {
          [GEMINI_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true, installedAt: 1 },
        },
      },
    });
    t.origins.clear();
    t.origins.add('http://127.0.0.1/*');
    t.origins.add('https://gemini.google.com/*');
    t.routes['/v1/ext/poll'] = () => json({ ok: true, data: { kind: 'unpaired' } });
    await t.owner.wake();

    const poll = t.requests.find((r) => r.path === '/v1/ext/poll')?.body as {
      sites?: Partial<
        Record<BridgeSite, { enabled: boolean; policy: { state: string }; ops: { name: string }[] }>
      >;
      capabilities?: { ops: { name: string }[] };
      policy?: { state: string };
    };
    expect(poll.sites?.gemini).toMatchObject({ enabled: true, policy: { state: 'allowed' } });
    expect(poll.sites?.gemini?.ops.map((item) => item.name)).toContain('tools.select');
    expect(poll.sites?.chatgpt).toMatchObject({ enabled: false });
    const opNames = poll.capabilities?.ops.map((item) => item.name) ?? [];
    expect(opNames).toEqual([]);
    expect(poll.policy?.state).toBe('denied');
    expect(Object.keys(poll.sites ?? {}).sort()).toEqual([...BRIDGE_SITES].sort());
    expect(poll.sites?.gemini?.ops.map((item) => item.name)).toContain('composer.send');
    expect(poll.sites?.chatgpt?.ops).toEqual([]);
  });

  it('exposes only ChatGPT ops and policy to legacy peers even when every site is enabled', async () => {
    const local = testArea({
      [StorageKeys.PLUGINS_STATE]: Object.fromEntries(
        BRIDGE_SITES.map((site) => [BRIDGE_SITE_TABLE[site].pluginId, { enabled: true }]),
      ),
    });
    const policy = createBridgePolicy({
      local,
      extensionVersion: '2.1.0',
      packaged: null,
      loadEntry: async () => null,
      loadSiteEntry: async () => null,
      refreshCatalog: async () => {},
      hasOrigin: async () => true,
      loadOnlineUpdatesEnabled: async () => true,
    });
    const gate = await policy.status();
    const snapshot = buildPollCapabilities(
      gate,
      new Set<OpName>(['tools.select', 'composer.send', 'catalog.refresh']),
      new Set(),
    );
    expect(snapshot.policy.state).toBe('stale');
    expect(snapshot.ops.map((op) => op.name)).toEqual(['catalog.refresh']);
    for (const site of BRIDGE_SITES.filter((site) => site !== 'chatgpt')) {
      expect(snapshot.sites[site].enabled).toBe(true);
      expect(snapshot.sites[site].ops.map((op) => op.name)).toContain('tools.select');
    }
  });

  it('never offers ChatGPT the ops only Google AI page runtimes run', async () => {
    const local = testArea({
      [StorageKeys.PLUGINS_STATE]: Object.fromEntries(
        BRIDGE_SITES.map((site) => [BRIDGE_SITE_TABLE[site].pluginId, { enabled: true }]),
      ),
    });
    const policy = createBridgePolicy({
      local,
      extensionVersion: '2.1.0',
      packaged: null,
      loadEntry: async () => null,
      loadSiteEntry: async () => null,
      refreshCatalog: async () => {},
      hasOrigin: async () => true,
      loadOnlineUpdatesEnabled: async () => true,
    });
    const gate = await policy.status();
    const allowAll = (site: BridgeSite) => ({
      ...gate.sites[site],
      hostPermission: true,
      verdict: {
        state: 'allowed' as const,
        allow: ['model.inspect', 'tools.select', 'model.select'] as OpName[],
        revision: 1,
      },
    });
    const snapshot = buildPollCapabilities(
      {
        ...gate,
        sites: Object.fromEntries(BRIDGE_SITES.map((site) => [site, allowAll(site)])) as never,
      },
      new Set<OpName>(['model.inspect', 'tools.select', 'model.select']),
      new Set(),
    );
    expect(snapshot.sites.chatgpt.ops.map((op) => op.name)).toEqual(['model.select']);
    expect(snapshot.ops.map((op) => op.name)).toEqual(['model.select']);
    expect(snapshot.sites.gemini.ops.map((op) => op.name)).toEqual([
      'model.inspect',
      'tools.select',
      'model.select',
    ]);
  });

  it('calls policy.refreshIfOld with resolved site when dispatching a new job task', async () => {
    const d = setupDispatcher();
    const dispatcher = d.make();
    const openFlow: ValidatedBridgeTask = {
      ...makeTask('conversation.open', 'TF1', 'JF1'),
      op: 'conversation.open',
      params: { site: 'flow', new: true },
    };
    await dispatcher.onTask(openFlow);
    expect(d.policy.refreshIfOld).toHaveBeenCalledWith('flow');
  });

  it('opens a Gemini tab, rejects ChatGPT spoof hello, and accepts Gemini hello', async () => {
    const d = setupDispatcher();
    const dispatcher = d.make();
    const openGemini: ValidatedBridgeTask = {
      ...makeTask('conversation.open', 'TG1', 'JG1'),
      op: 'conversation.open',
      params: { site: 'gemini', new: true },
    };
    await dispatcher.onTask(openGemini);
    const created = vi.mocked(d.page.api.create).mock.calls[0]?.[0];
    expect(created?.url).toBe('https://gemini.google.com/app');

    const tabId = (await d.store.listTabs())[0]!.tabId;
    expect(await dispatcher.onHello(contentSender(tabId, 'DOC-WRONG'), 'nonce-wrong')).toBe(false);
    expect(
      await dispatcher.onHello(
        siteSender(tabId, 'https://gemini.google.com/app', 'DOC-GEM'),
        'nonce-gem',
      ),
    ).toBe(true);
    expect(d.page.starts()[0]?.message.task).toMatchObject({
      op: 'conversation.ready',
      params: { ensureMode: 'chat' },
    });
  });
});

// @vitest-environment-options { "url": "https://claude.ai/chat/example" }
import { afterEach, expect, it } from 'vitest';

import { BUNDLED_SITE_ADAPTERS, requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { CatalogTimelineAdapter } from '@/features/timeline/adapters/catalog/CatalogTimelineAdapter';
import { CatalogTurnOwnership } from '@/features/timeline/adapters/catalog/CatalogTurnOwnership';
import { buildConversationId } from '@/features/timeline/adapters/catalog/conversationId';
import { buildCatalogExportAdapter } from '@/pages/content/export/adapter/platform/catalog';
import { captureCatalogWindow } from '@/pages/content/export/sites/catalogReader';

import { loadConversationReader } from '../readers';

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, '', '/chat/example');
});

it.each(BUNDLED_SITE_ADAPTERS.map((site) => [site.id, site] as const))(
  'loads the %s reader safely with an empty transcript',
  async (id, site) => {
    const reader = await loadConversationReader(site);
    expect(reader.siteId).toBe(id);
    expect(reader.read()).toMatchObject({
      identity: { siteId: id },
      messages: [],
      generating: false,
    });
    expect(reader.composer()).toBeNull();
    expect(reader.sendButton()).toBeNull();
    expect(reader.sidebar()).toBeNull();
  },
);

it('reads Grok’s editor without a CSS class or online locator contract and rejects reply copies', async () => {
  const reader = await loadConversationReader(requireBundledSiteAdapter('grok'));
  document.body.innerHTML = `<form data-composer>
    <div data-testid="chat-input"><div data-query-bar-editor role="textbox" contenteditable="true"></div></div>
    <button data-testid="chat-submit" type="submit"></button>
  </form>`;
  const form = document.querySelector('form')!;
  expect(reader.composer()).toBe(form.querySelector('[data-query-bar-editor]'));
  expect(reader.sendButton()).toBe(form.querySelector('button'));

  const reply = document.createElement('div');
  reply.dataset.testid = 'assistant-message';
  document.body.append(reply);
  reply.append(form);
  expect(reader.composer()).toBeNull();
  expect(reader.sendButton()).toBeNull();
});

it('reads the same Claude messages, keys and route for export and navigation despite hidden or nested hosts', async () => {
  document.body.innerHTML = `
    <div hidden data-autoscroll-container="true"><div data-testid="user-message">Old</div>
      <div data-testid="assistant-message" data-is-streaming="true">Unrelated</div></div>
    <div id="active" data-autoscroll-container="true">
      <div data-turn-key="x" data-testid="assistant-message">Orphan</div>
      <div data-turn-key="y"><div data-testid="user-message">Question</div></div>
      <div data-turn-key="z" data-testid="assistant-message"><div class="font-claude-message">Answer</div></div>
      <div data-turn-key="p" data-testid="user-message">Pending</div>
    </div>
    <div data-composer-card-holder><div><div data-testid="chat-input" contenteditable="true"></div><button data-testid="chat-input-send"></button></div></div>`;
  const site = requireBundledSiteAdapter('claude');
  const reader = await loadConversationReader(site);
  const adapter = buildCatalogExportAdapter(site);
  const root = adapter.resolveConversationRoot([], document);
  const snapshot = reader.read();
  expect(snapshot.root).toBe(root);
  expect(root.id).toBe('active');
  const exported = captureCatalogWindow(site, adapter, root);
  expect(exported.map((item) => item.text)).toEqual(['Orphan', 'Question', 'Answer', 'Pending']);
  expect(exported.map((item) => item.nativeId)).toEqual(snapshot.messages.map((item) => item.key));
  expect(snapshot.messages[0]).toMatchObject({ role: 'assistant', prompt: null });
  expect(snapshot.messages[2]).toMatchObject({
    role: 'assistant',
    prompt: snapshot.messages[1].host,
  });
  expect(snapshot.generating).toBe(false);
  expect(reader.composer()).toBe(document.querySelector('[data-testid="chat-input"]'));
  expect(reader.sendButton()).toBe(document.querySelector('button'));
  const config = {
    siteId: site.id,
    siteLabel: site.label,
    turnSelector: site.selectors.userTurn,
    assistantTurnSelector: site.selectors.assistantTurn,
    conversationIdPattern: site.conversationIdPattern,
    scrollContainerSelector: site.selectors.scrollContainer,
    pluginId: 'test',
    coachmarkId: 'test',
    position: 'right' as const,
  };
  const route = () => buildConversationId(config);
  const owner = new CatalogTurnOwnership({ routeId: route, starId: route });
  owner.begin();
  const timeline = new CatalogTimelineAdapter(config, owner);
  try {
    const { markers } = timeline.turns.read([]);
    expect(markers.map((m) => m.summary)).toEqual(['Question', 'Pending']);
    expect(markers.map((m) => m.assistantSummary)).toEqual(['Answer', '']);
    expect(markers[0].element).toBe(snapshot.messages[1].host);
    expect(adapter.extractConversationIdFromUrl()).toBe(snapshot.identity.conversationId);
    expect(route()).toBe('claude:conv:example');
    document.querySelector('[data-turn-key="z"]')?.setAttribute('data-is-streaming', 'true');
    expect(reader.read().generating).toBe(true);
    history.replaceState(null, '', '/new');
    expect(reader.identity().conversationId).toBeNull();
    expect(adapter.extractConversationIdFromUrl()).toBeNull();
    expect(timeline.storage.isCurrent()).toBe(false);
  } finally {
    timeline.turns.stop();
  }
});

it('keeps Kimi reasoning and controls out of both the content view and the export clone', async () => {
  const site = requireBundledSiteAdapter('kimi');
  document.body.innerHTML = `<div class="chat-detail-main">
    <div class="segment-user" data-archer-id="1">Ask</div>
    <div class="segment-assistant" data-archer-id="2"><div class="thinking-container">Private<img src="thought.png"></div><p>Visible</p><button>Copy</button><img src="answer.png"></div></div>`;
  const reader = await loadConversationReader(site);
  const before = document.body.innerHTML;
  const message = reader.read().messages[1];
  const content = reader.content(message);
  expect(content.thoughts).toHaveLength(1);
  expect(content.text).toBe('Visible');
  expect(content.images.map((img) => img.getAttribute('src'))).toEqual(['answer.png']);
  const exported = captureCatalogWindow(site, buildCatalogExportAdapter(site));
  expect(exported[1].text).toContain('Visible');
  expect(exported[1].content.html).not.toMatch(/Private|thought.png|Copy/);
  expect(document.body.innerHTML).toBe(before);
});

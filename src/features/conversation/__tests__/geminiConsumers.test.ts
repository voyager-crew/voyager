// @vitest-environment-options { "url": "https://gemini.google.com/u/0/app/abbaabba" }
import { afterEach, expect, it } from 'vitest';

import { collectSiteCheckDiagnostics } from '@/core/services/siteCheckDiagnostics';
import {
  findAssistantTurnAfterUserKey,
  readUserTurnKey,
} from '@/features/plugins/builtin/googleAiLocalBridge/gemini/pageReaders';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { buildGeminiAdapter } from '@/pages/content/export/adapter/platform/gemini';
import { createConversationCollector } from '@/pages/content/export/conversationCollector';
import { startExportSelectionSession } from '@/pages/content/export/exportSelectionSession';
import { readReactTurnKey } from '@/pages/content/fork/turnId';
import { collectHighlightTurns } from '@/pages/content/highlight/dom';
import { GeminiTimelineTurnSource } from '@/pages/content/timeline/GeminiTimelineTurnSource';

import { observeTimeline } from '../health';
import { loadConversationReader } from '../readers';

afterEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

function prompt(i: number): string {
  return `<section data-test-id="user-query"><div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p>Q${i}</p></div></div></section>`;
}

function reply(i: number): string {
  return `<section data-test-id="model-response" data-turn-status>
    <model-thoughts><div class="thoughts-content">Thought${i}</div></model-thoughts>
    <div data-model-response-turn-id="r_0000000${i}" data-highlight-to-ask-host data-inline-copy-host>
    <div><p><span>A${i}</span></p></div></div>
    <div role="toolbar" data-testid="chat-response-action-bar"></div>
  </section>`;
}

it('pairs the same live hosts across the Bridge, export, highlights, timeline and fork after a streamed reply', async () => {
  document.body.innerHTML = `<main><div data-chat-container><div data-chat-scrollport data-id>
    <div role="presentation"><article id="thread">
      <div>${prompt(1)}${reply(1)}</div>
      <div data-testid="latest-turn-exchange">${prompt(2)}</div>
    </article></div>
  </div></div></main>`;
  const site = requireBundledSiteAdapter('gemini');
  const reader = await loadConversationReader(site);
  const collector = createConversationCollector(buildGeminiAdapter(site));
  const timeline = new GeminiTimelineTurnSource(false);
  const controller = new AbortController();
  try {
    expect(await timeline.initialize(controller.signal)).toBe(true);
    const pending = reader.read().messages[2].host;
    const key = readUserTurnKey(pending, 1);
    expect(findAssistantTurnAfterUserKey(key)?.assistant).toBeNull();
    expect(readReactTurnKey(pending)).toBeNull();
    expect(collectHighlightTurns()).toHaveLength(1);
    const before = timeline.read([]);
    expect(before.markers.map((m) => m.assistantSummary)).toEqual(['A1', '']);
    pending.insertAdjacentHTML('afterend', reply(2));
    const messages = reader.read().messages;
    const last = messages[3];
    if (last.role !== 'assistant') throw new Error('Expected the streamed reply');
    expect(last.prompt).toBe(pending);
    expect(reader.content(last).text).toBe('A2');
    expect(findAssistantTurnAfterUserKey(key)?.assistant).toBe(last.host);
    expect(readReactTurnKey(pending)).toBe('s-00000002');
    const highlights = collectHighlightTurns();
    const pairs = collector.collectChatPairs();
    expect(pairs).toHaveLength(2);
    const after = timeline.read(before.markers);
    expect(after.markers.map((m) => m.assistantSummary)).toEqual(['A1', 'A2']);
    for (const [index, pair] of pairs.entries()) {
      expect(pair.userElement).toBe(after.markers[index].element);
      expect(pair.userElement).toBe(highlights[index].userElement);
      expect(pair.assistantHostElement).toBe(messages[2 * index + 1].host);
      expect(pair.assistantHostElement).toBe(highlights[index].assistantHost);
      expect(pair.assistant).toBe('A' + (index + 1));
    }
  } finally {
    controller.abort();
    timeline.stop();
    collector.releaseCanvasDocs();
  }
});

it('ignores a message-content inside a nonstandard thought panel in every exported representation', async () => {
  document.body.innerHTML = `<main><div class="conversation-container">
    <user-query><div class="user-query-container"><p class="query-text-line">Q</p></div></user-query>
    <model-response><div data-test-id="thought-details"><message-content>Hidden content</message-content></div>
      <message-content><p>Visible answer</p></message-content>
    </model-response>
  </div></main>`;
  const site = requireBundledSiteAdapter('gemini');
  const reader = await loadConversationReader(site);
  const collector = createConversationCollector(buildGeminiAdapter(site));
  try {
    const message = reader.read().messages[1];
    expect(reader.content(message).text).toBe('Visible answer');
    const selection = collector.collectSelectionMessages();
    const answer = selection.find(({ role }) => role === 'assistant');
    expect(answer?.text).toBe('Visible answer');
    const exported = collector.turnsForMessageIds(
      new Set(selection.map(({ messageId }) => messageId)),
    );
    expect(exported[0].assistantContent?.text).toContain('Visible answer');
    expect(exported[0].assistantContent?.html).not.toContain('Hidden content');
  } finally {
    collector.releaseCanvasDocs();
  }
});

it('keeps decorated native replies readable during selection and removes decoration ownership on cancel', async () => {
  document.body.innerHTML = `<main><article>${prompt(1)}${reply(1)}</article></main>`;
  const site = requireBundledSiteAdapter('gemini');
  const reader = await loadConversationReader(site);
  const collector = createConversationCollector(buildGeminiAdapter(site));
  const messages = collector.collectSelectionMessages();
  expect(messages).toHaveLength(2);
  const session = startExportSelectionSession({
    t: (key) => key,
    readMessages: collector.collectSelectionMessages,
    anchors: collector,
    initialSelectedMessageId: null,
    isSameConversation: () => true,
    abortExport: () => {},
    onConfirm: async () => {},
  });
  try {
    expect(document.querySelectorAll('.gv-export-msg-host')).toHaveLength(2);
    expect(collector.collectSelectionMessages().map((message) => message.text)).toEqual([
      'Q1',
      'A1',
    ]);
    expect(reader.read().messages).toHaveLength(2);
    expect(collectHighlightTurns()).toHaveLength(1);
  } finally {
    session.cancel();
    await session.done;
    collector.releaseCanvasDocs();
  }
  expect(document.querySelectorAll('.gv-export-msg-host')).toHaveLength(0);
  messages[0].hostElement.classList.add('gv-export-msg-host');
  expect(reader.read().messages.some((message) => message.role === 'user')).toBe(false);
});

it('keeps timeline counts during Gemini account hydration in a numbered slot', () => {
  const abort = new AbortController();
  const update = observeTimeline('gemini', abort.signal);
  try {
    update(3, 5, false);
    const account = document.createElement('button');
    account.dataset.email = 'a@example.org';
    document.body.append(account);
    const counts = () =>
      collectSiteCheckDiagnostics().find((section) => section.name === 'timeline');
    expect(counts()?.rows).toContainEqual({ key: 'markers', value: '5' });
    account.dataset.email = 'b@example.org';
    expect(counts()).toBeUndefined();
    update(1, 1, false);
    expect(counts()?.rows).toContainEqual({ key: 'markers', value: '1' });
  } finally {
    abort.abort();
  }
});

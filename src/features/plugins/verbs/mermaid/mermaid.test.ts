import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createContentExtractor } from '@/features/export/services/DOMContentExtractor';
import { turnSummary } from '@/features/timeline/adapters/catalog/turnHash';
import { buildChatGptAdapter } from '@/pages/content/export/adapter/platform/chatgpt';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import manifest from '../../catalog/sites/chatgpt/plugins/diagram-rendering/plugin.json';
import { PluginScope } from '../../runtime/pluginScope';
import type { SiteAdapter } from '../../types';
import { getPrimitive } from '../registry';
import type { PrimitiveContext } from '../types';
import { mermaidPrimitive } from './index';

const library = vi.hoisted(() => ({ initialize: vi.fn(), render: vi.fn() }));
vi.mock('mermaid', () => ({ default: library }));
vi.mock('@/pages/content/mermaid/isolatedRender', async () => ({
  renderInIsolatedDocument: async (
    request: import('@/pages/mermaidRenderer/protocol').MermaidRenderRequest,
  ) => ({
    kind: 'rendered',
    diagram: await (await import('@/pages/mermaidRenderer/render')).renderMermaidDocument(request),
  }),
}));

const FLOWCHART = 'flowchart TD\n  Start --> Middle\n  Middle --> Finish\n  Finish --> Done';

/** ChatGPT's reply code block: header label, copy button, then `code.language-*`. */
function chatgptReply(source: string, language = 'mermaid'): HTMLElement {
  const reply = document.createElement('div');
  reply.setAttribute(
    'data-chatgpt-selection-message-id',
    `m${document.querySelectorAll('*').length}`,
  );
  reply.innerHTML =
    '<div class="markdown"><p>Here it is:</p><pre class="overflow-visible!"><div class="contain-inline-size">' +
    `<div class="flex items-center">${language}</div>` +
    '<div class="sticky"><button aria-label="Copy">Copy code</button></div>' +
    `<div class="overflow-y-auto p-4" dir="ltr"><code class="whitespace-pre! language-${language}"></code></div>` +
    '</div></pre></div>';
  reply.querySelector('code')!.textContent = source;
  document.querySelector('main')!.append(reply);
  return reply;
}

/** Claude's reply code block: label and copy button around `pre > code.language-*`. */
function claudeReply(source: string, language = 'mermaid'): HTMLElement {
  const reply = document.createElement('div');
  reply.className = 'font-claude-message';
  reply.innerHTML =
    `<div class="relative group/copy"><div class="text-text-500">${language}</div>` +
    '<div class="overflow-x-auto"><pre class="code-block__code">' +
    `<code class="language-${language}"></code></pre></div></div>`;
  reply.querySelector('code')!.textContent = source;
  document.querySelector('main')!.append(reply);
  return reply;
}

const sites = [
  { adapter: requireBundledSiteAdapter('chatgpt'), reply: chatgptReply },
  { adapter: requireBundledSiteAdapter('claude'), reply: claudeReply },
];
const chatgpt = sites[0];

let scope: PluginScope;

// The fixtures model `pre` blocks (ChatGPT before October 2026, Claude); ChatGPT's
// adapter now names its newer block, so point the engine at `pre` explicitly.
function activate(adapter: SiteAdapter, params = { codeBlock: 'pre' }) {
  let counter: () => number = () => -1;
  const context: PrimitiveContext = {
    doc: document,
    adapter,
    pluginId: 'test.diagram-rendering',
    settings: {},
    setTargetCounter: (count) => (counter = count),
  };
  void mermaidPrimitive.activate(scope, params, context);
  return { count: () => counter() };
}

const panelOf = (reply: Element) => reply.querySelector<HTMLElement>('.gv-diagram-panel');
const drawn = (reply: Element) =>
  panelOf(reply)?.shadowRoot?.querySelector('.diagram')?.textContent ?? null;
/** Runs the engine's 1 s rescan (`RESCAN_DELAY_MS`) that DOM edits and released blocks queue. */
const rescan = (periods = 1) => vi.advanceTimersByTimeAsync(periods * 1_000);

beforeEach(() => {
  // Advance the shared scan deadline with its timers. Library promises stay real.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  library.initialize.mockReset();
  library.render.mockReset();
  library.render.mockResolvedValue({ svg: '<svg><text>Diagram</text></svg>' });
  document.head.replaceChildren();
  document.body.innerHTML = '<main></main>';
  scope = new PluginScope();
});

afterEach(async () => {
  await scope.dispose();
  vi.useRealTimers();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-gv-scheme');
});

describe('mermaid primitive', () => {
  it('accepts optional selectors and rejects anything else', () => {
    expect(mermaidPrimitive.validateParams(undefined)).toEqual({ success: true, data: {} });
    const params = { codeBlock: '.md-code-block', code: 'pre', language: '.label' };
    expect(mermaidPrimitive.validateParams(params)).toEqual({ success: true, data: params });
    expect(mermaidPrimitive.validateParams({ codeLine: ' ' }).success).toBe(false);
    expect(mermaidPrimitive.validateParams({ theme: 'dark' }).success).toBe(false);
    expect(mermaidPrimitive.validateParams([]).success).toBe(false);
  });

  it('a ChatGPT mermaid code block renders as a diagram', async () => {
    const reply = chatgptReply(FLOWCHART);
    const { count } = activate(chatgpt.adapter);

    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));
    const pre = reply.querySelector('pre')!;
    expect(panelOf(reply)!.nextElementSibling).toBe(pre);
    expect(pre.hasAttribute('data-gv-diagram-hidden')).toBe(true);
    expect(library.render).toHaveBeenCalledWith(expect.any(String), FLOWCHART);
    // Plugin sites export the code, so no second light-theme render.
    expect(library.render).toHaveBeenCalledTimes(1);
    expect(count()).toBe(1);
  });

  it.each(sites)('renders a mermaid block that arrives later on $adapter.label', async (site) => {
    activate(site.adapter);
    const reply = site.reply(FLOWCHART);
    expect(panelOf(reply)).toBeNull();

    await rescan();
    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));
    expect(reply.querySelector('pre')!.hasAttribute('data-gv-diagram-hidden')).toBe(true);
  });

  it('turning the plugin off restores the code block', async () => {
    const reply = chatgptReply(FLOWCHART);
    const markdown = reply.querySelector('.markdown')!;
    const before = markdown.innerHTML;
    const pre = reply.querySelector('pre')!;
    const copy = reply.querySelector('button')!;
    activate(chatgpt.adapter);
    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));

    await scope.dispose();

    expect(panelOf(reply)).toBeNull();
    expect(markdown.innerHTML).toBe(before);
    expect(reply.querySelector('pre')).toBe(pre);
    expect(reply.querySelector('button')).toBe(copy);
    expect(document.getElementById('gv-mermaid-styles')).toBeNull();
    expect(document.querySelector('style[data-gv-plugin-scope]')).toBeNull();
  });

  it('turning the plugin off closes an open fullscreen diagram', async () => {
    const reply = chatgptReply(FLOWCHART);
    activate(chatgpt.adapter);
    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    panelOf(reply)!.shadowRoot!.querySelector<HTMLElement>('.diagram')!.click();
    expect(document.querySelector('.gv-mermaid-modal')).not.toBeNull();

    await scope.dispose();

    expect(document.querySelector('.gv-mermaid-modal')).toBeNull();
    const types = (spy: typeof added) => spy.mock.calls.map(([type]) => type).sort();
    expect(added.mock.calls.length).toBeGreaterThan(0);
    expect(types(removed)).toEqual(types(added));
    added.mockRestore();
    removed.mockRestore();
  });

  it('two diagram plugins on one block settle without redrawing', async () => {
    const reply = chatgptReply(FLOWCHART);
    const first = scope;
    activate(chatgpt.adapter);
    const second = new PluginScope();
    scope = second;
    activate(chatgpt.adapter);
    scope = first;

    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));
    // Two rescan periods: competing panels would displace each other on every one.
    await rescan(2);

    expect(reply.querySelectorAll('.gv-diagram-panel')).toHaveLength(1);
    expect(library.render).toHaveBeenCalledTimes(1);
    expect(panelOf(reply)!.nextElementSibling).toBe(reply.querySelector('pre'));

    // The other plugin takes the block over once the owner turns off.
    await first.dispose();
    expect(panelOf(reply)).toBeNull();
    await rescan();
    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));
    expect(reply.querySelectorAll('.gv-diagram-panel')).toHaveLength(1);
    expect(library.render).toHaveBeenCalledTimes(2);
    scope = second;
  });

  it('a non-mermaid code block is left alone', async () => {
    // Mermaid-looking text under another language label stays code, as on Gemini.
    const python = chatgptReply(FLOWCHART, 'python');
    const short = chatgptReply('graph TD\nA-->B', 'text');
    const mermaid = chatgptReply(FLOWCHART);
    activate(chatgpt.adapter);

    await vi.waitFor(() => expect(drawn(mermaid)).toBe('Diagram'));
    for (const reply of [python, short]) {
      expect(panelOf(reply)).toBeNull();
      expect(reply.querySelector('pre')!.hasAttribute('data-gv-diagram-hidden')).toBe(false);
    }
    expect(library.render).toHaveBeenCalledTimes(1);
  });

  it('an unlabelled block that reads as a complete diagram renders', async () => {
    const reply = chatgptReply(FLOWCHART, 'plaintext');
    activate(chatgpt.adapter);

    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));
  });

  it('a code block in a user message is left alone', async () => {
    const user = document.createElement('div');
    user.setAttribute('data-message-author-role', 'user');
    user.innerHTML = '<pre><code class="language-mermaid"></code></pre>';
    user.querySelector('code')!.textContent = FLOWCHART;
    document.querySelector('main')!.append(user);
    const reply = chatgptReply(FLOWCHART);
    activate(chatgpt.adapter);

    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));
    expect(panelOf(user)).toBeNull();
  });

  it('the Code toggle shows the untouched host block and keeps the choice across redraws', async () => {
    const reply = chatgptReply(FLOWCHART);
    const pre = reply.querySelector('pre')!;
    activate(chatgpt.adapter);
    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));
    const [diagramButton, codeButton] = Array.from(
      panelOf(reply)!.shadowRoot!.querySelectorAll('button'),
    );

    codeButton.click();
    expect(pre.hasAttribute('data-gv-diagram-hidden')).toBe(false);
    expect(codeButton.getAttribute('aria-pressed')).toBe('true');

    library.render.mockResolvedValue({ svg: '<svg><text>Updated</text></svg>' });
    reply.querySelector('code')!.textContent = `${FLOWCHART}\n  Done --> Again`;
    await rescan();
    await vi.waitFor(() => expect(drawn(reply)).toBe('Updated'));
    expect(pre.hasAttribute('data-gv-diagram-hidden')).toBe(false);
    expect(reply.querySelectorAll('.gv-diagram-panel')).toHaveLength(1);

    diagramButton.click();
    expect(pre.hasAttribute('data-gv-diagram-hidden')).toBe(true);
  });

  it('a syntax error shows the error card instead of the diagram', async () => {
    library.render.mockRejectedValue(new Error('Parse error on line 2'));
    const reply = chatgptReply('flowchart TD\n  A -->');
    activate(chatgpt.adapter);

    await vi.waitFor(() => expect(drawn(reply)).toContain('Parse error on line 2'));
  });

  it('a rendered reply keeps its timeline summary and exports its code', async () => {
    const reply = chatgptReply(FLOWCHART);
    const summary = turnSummary(reply);
    activate(chatgpt.adapter);
    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));

    expect(turnSummary(reply)).toBe(summary);
    const extractor = createContentExtractor(buildChatGptAdapter(chatgpt.adapter));
    const exported = extractor.extractAssistantContent(reply);
    expect(exported.text).toContain(`\`\`\`mermaid\n${FLOWCHART}\n\`\`\``);
    expect(exported.text).not.toContain('Diagram');
  });

  it('draws with the page scheme and redraws when it changes', async () => {
    document.documentElement.setAttribute('data-gv-scheme', 'dark');
    const reply = chatgptReply(FLOWCHART);
    activate(chatgpt.adapter);
    await vi.waitFor(() => expect(drawn(reply)).toBe('Diagram'));
    expect(library.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark' }));

    library.render.mockResolvedValue({ svg: '<svg><text>Light</text></svg>' });
    document.documentElement.setAttribute('data-gv-scheme', 'light');

    await vi.waitFor(() => expect(drawn(reply)).toBe('Light'));
    expect(library.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: 'default' }),
    );
  });

  it("ChatGPT's diagram plugin leaves Mermaid to ChatGPT's own preview", async () => {
    // ChatGPT draws Mermaid itself; a second copy from the plugin would duplicate it.
    const reply = document.createElement('div');
    reply.setAttribute('data-chatgpt-selection-message-id', 'm1');
    reply.innerHTML =
      '<div data-markdown-copy="code-block"><div data-markdown-copy="exclude">' +
      '<span class="truncate">mermaid</span></div><code></code></div>';
    reply.querySelector('code')!.textContent = FLOWCHART;
    document.querySelector('main')!.append(reply);
    const context: PrimitiveContext = {
      doc: document,
      adapter: chatgpt.adapter,
      pluginId: manifest.id,
      settings: {},
      setTargetCounter: () => {},
    };

    for (const op of manifest.contributes.domOps) {
      void getPrimitive(op.handler)!.activate(scope, op.params as never, context);
    }
    await rescan();

    expect(panelOf(reply)).toBeNull();
    expect(library.render).not.toHaveBeenCalled();
  });

  it('a page without Mermaid never loads the library', async () => {
    chatgptReply('print("hi")', 'python');
    activate(chatgpt.adapter);
    await rescan();

    expect(library.initialize).not.toHaveBeenCalled();
  });
});

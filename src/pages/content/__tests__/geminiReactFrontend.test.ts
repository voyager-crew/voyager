/**
 * The rewritten Gemini frontend some accounts get (#1113): React, atomic classes, a Lexical
 * composer. The fixture keeps only the structure and the data attributes from the reporter's
 * Site check picks; the atomic `x…` classes are left out because they are build hashes.
 */
import { marked } from 'marked';
import { afterEach, describe, expect, it } from 'vitest';

import { findOwnedGeminiMainInputs } from '@/core/gemini/composer/ownedInput';
import { resolveGeminiConversationRoot } from '@/core/gemini/content/conversation';
import { readGeminiUserLines } from '@/core/gemini/content/reads';
import { hasGeminiBoundaryConflict } from '@/core/gemini/domBoundary';
import { resolveGeminiUserLatexLines } from '@/core/gemini/math/userLatex';
import { acceptsGeminiTurnCollection } from '@/core/gemini/turnIntegrity';
import { getGeminiTurnSelectors } from '@/core/gemini/turnSelectors';
import { createContentExtractor } from '@/features/export/services/DOMContentExtractor';
import { geminiAdapter } from '@/features/plugins/sites/adapters/gemini';
import { resetPageUrl, setPageUrl } from '@/tests/pageUrl';

import { resolveExportAdapter } from '../export/adapter/platformAdapters';
import { createConversationCollector } from '../export/conversationCollector';
import { createGeminiCollectorPolicy } from '../export/sites/geminiCollectorPolicy';
import { GeminiTimelineTurnSource } from '../timeline/GeminiTimelineTurnSource';
import { installGeminiSelectorPatch } from './geminiOnlineSelectorFixture';

function exchange(prompt: string, answer: string, latest = false): string {
  return `<article><div><div${latest ? ' data-testid="latest-turn-exchange"' : ''}>
    <section data-test-id="user-query">
      <div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p>${prompt}</p><p>second line</p></div></div>
    </section>
    <section data-test-id="model-response" data-turn-status>
      <div data-model-response-turn-id data-inline-copy-host><div><div data-inline-copy-host><div><p><span>${answer}</span></p></div></div></div></div>
      <div role="toolbar" data-testid="chat-response-action-bar"><div>
        <button aria-pressed="false" data-testid="response-copy-button"><span aria-hidden="true"></span></button>
        <span><button data-testid="response-more-button" aria-haspopup="menu" aria-expanded="false"><span aria-hidden="true"></span></button></span>
      </div></div>
    </section>
  </div></div></article>`;
}

function mountReactPage(): void {
  document.body.innerHTML = `<div data-chat-container>
    <div data-chat-scrollport data-id><div role="presentation">
      ${exchange('first prompt', 'first answer')}
      ${exchange('latest prompt', 'latest answer', true)}
    </div></div>
    <div data-chat-composer-dock><div><div><form><div><div>
      <div data-dark><span aria-hidden="true"><span></span><span></span></span>
        <div role="textbox" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"><p><br></p></div>
      </div>
    </div></div></form></div></div></div>
  </div>`;
}

let stopPatch = () => {};

afterEach(() => {
  stopPatch();
  stopPatch = () => {};
  document.body.innerHTML = '';
  localStorage.clear();
  resetPageUrl();
});

describe('Gemini React frontend', () => {
  it('lists every user turn on the timeline', async () => {
    mountReactPage();
    const source = new GeminiTimelineTurnSource(false);
    expect(await source.initialize(new AbortController().signal)).toBe(true);
    expect(source.count()).toBe(2);
    // Each exchange is its own article, so the timeline must watch the whole conversation.
    expect(source.root).toBe(document.body);
    source.stop();
  });

  it('roots the conversation at the scrollport', () => {
    mountReactPage();
    const scrollport = document.querySelector('[data-chat-scrollport]');
    expect(resolveGeminiConversationRoot(getGeminiTurnSelectors('turn.user'))).toBe(scrollport);
    expect(document.querySelector(geminiAdapter.selectors.scrollContainer!)).toBe(scrollport);
  });

  it('reads the prompt paragraphs as lines', () => {
    mountReactPage();
    const turn = document.querySelector<HTMLElement>('section[data-test-id="user-query"]')!;
    expect(Array.from(readGeminiUserLines(turn), (line) => line.textContent)).toEqual([
      'first prompt',
      'second line',
    ]);
  });

  it('exports an image uploaded with a prompt, and no other image in the turn', () => {
    setPageUrl('https://gemini.google.com/app/abc');
    mountReactPage();
    // From a Site check pick in #1113: the upload is a thumbnail button above the prompt bubble.
    const prompt = document.querySelector<HTMLElement>('section[data-test-id="user-query"]')!;
    prompt.insertAdjacentHTML(
      'afterbegin',
      `<div>
        <button data-base-ui-tooltip-trigger data-ve-uid><div data-trigger-disabled><img src="https://lh3.google.com/gg/upload-1" alt=""></div></button>
        <button data-base-ui-tooltip-trigger data-ve-uid><div data-trigger-disabled><img src="https://www.gstatic.com/icons/pdf.png" alt=""></div></button>
      </div>`,
    );
    const adapter = resolveExportAdapter();
    const [first] = createConversationCollector(adapter).collectChatPairs();
    expect(first.userElement).toBe(prompt);

    const content = createContentExtractor(adapter).extractUserContent(first.userElement!);
    expect(content.hasImages).toBe(true);
    expect(content.html).toContain('src="https://lh3.google.com/gg/upload-1"');
    expect(content.html).not.toContain('gstatic.com');
    expect(content.text).toContain('first prompt');
  });

  it('owns the Lexical editor as the main composer, not an editor inside a turn', () => {
    mountReactPage();
    const lexical = document.querySelector('[data-lexical-editor="true"]');
    document
      .querySelector('[data-testid="user-prompt-bubble"]')!
      .insertAdjacentHTML('beforeend', '<div contenteditable="true" role="textbox"></div>');
    expect(findOwnedGeminiMainInputs(document)).toEqual([lexical]);
    expect(document.querySelector(geminiAdapter.selectors.composerRoot!)).toBe(
      document.querySelector('[data-chat-composer-dock] form'),
    );
  });

  it('resolves the reply a response menu belongs to for single-reply export', () => {
    setPageUrl('https://gemini.google.com/app/abc');
    mountReactPage();
    const policy = createGeminiCollectorPolicy(resolveExportAdapter());
    const [, latestMore] = document.querySelectorAll<HTMLElement>(
      '[data-testid="response-more-button"]',
    );
    expect(policy.assistantMessageIdFor(latestMore)).toBe('u-1:a');
  });

  it('accepts an online LaTeX line repair proved against the React prompt hosts', async () => {
    setPageUrl('https://gemini.google.com/app/abc');
    // A later rename drops the prompt-content test id, so only an online fix can find the lines.
    document.body.innerHTML = `<div data-chat-scrollport><article><div>
      <section data-test-id="user-query"><div data-testid="user-prompt-bubble"><div><p>a</p><p>b</p></div></div></section>
    </div></article></div>`;
    const lines = Array.from(document.querySelectorAll('p'));
    stopPatch = await installGeminiSelectorPatch({
      'userLatex.lines': ['section[data-test-id="user-query"] p'],
    });
    expect(resolveGeminiUserLatexLines(document).value).toEqual(lines);
  });

  it('treats the scrollport and composer dock as app regions beside the sidebar', () => {
    for (const region of [
      '<div data-chat-scrollport><article id="turn"><p id="text">x</p></article></div>',
      '<div data-chat-composer-dock><div id="turn"><p id="text">x</p></div></div>',
    ]) {
      // An outer landmark around the whole app is a shell, not a copied preview.
      document.body.innerHTML = `<form id="shell"><main><side-navigation-content></side-navigation-content>${region}</main></form>`;
      const text = document.getElementById('text')!;
      expect(hasGeminiBoundaryConflict(text, document.getElementById('turn'), 'form')).toBe(false);
    }
  });

  it('proves a renamed turn list against the exchange articles', () => {
    mountReactPage();
    const root = document.body;
    const users = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="user-prompt-bubble"]'),
    );
    const assistants = Array.from(
      document.querySelectorAll<HTMLElement>('[data-model-response-turn-id]'),
    );
    const none = { root, users: [], assistants: [] };
    expect(acceptsGeminiTurnCollection({ root, users, assistants }, none)).toBe(true);
    // Dropping a prompt would leave its exchange's answer paired with nothing.
    expect(acceptsGeminiTurnCollection({ root, users: users.slice(1), assistants }, none)).toBe(
      false,
    );
  });

  it('exports React code blocks as single fenced blocks with their language and formatting', () => {
    setPageUrl('https://gemini.google.com/app/abc');
    const codeBlock = (
      label: string,
      innerHtml: string,
      includeAriaLabel = true,
    ): string => `<div data-testid="code-block" translate="no">
      <div data-suppress-highlight-to-ask="">
        <span>${label}</span>
        <div>
          <button aria-label="Download code" type="button" data-testid="download-code-button"><span>arrow_circle_down</span></button>
          <button aria-label="Copy code" type="button" data-testid="gem-copy-button"><span>content_copy</span></button>
        </div>
      </div>
      <div dir="ltr" role="presentation">
        <div role="region"${includeAriaLabel ? ` aria-label="${label}"` : ''}>
          <div role="presentation"><pre dir="ltr"><code data-testid="code-content">${innerHtml}</code></pre></div>
        </div>
      </div>
    </div>`;

    document.body.innerHTML = `<div data-chat-scrollport><article><div>
      <section data-test-id="model-response" data-turn-status="settled">
        <div data-model-response-turn-id="r_1" data-inline-copy-host>
          <div>
            <div><p><span>Before shader</span></p></div>
            <div>${codeBlock('High-level shader language', 'Shader "Test"\n{\n    if (a &gt; 0) return 1;\n}\n')}</div>
            <div><p><span>Between</span></p></div>
            <div>${codeBlock('CSS', '<span>.card</span> {\n    <span>color</span>: red;\n}\n', false)}</div>
            <ol start="1"><li><div><p><span>In list:</span></p></div><div>${codeBlock('CSS', '<span>.pill</span> { border-radius: 999px; }\n')}</div></li></ol>
          </div>
        </div>
      </section>
    </div></article></div>`;

    const response = document.querySelector<HTMLElement>('section[data-test-id="model-response"]')!;
    const content =
      createContentExtractor(resolveExportAdapter()).extractAssistantContent(response);

    expect(content.hasCode).toBe(true);
    expect(content.text).toContain(
      'Before shader\n\n```high-level shader language\nShader "Test"\n{\n    if (a > 0) return 1;\n}\n\n```\nBetween',
    );
    expect(content.text).toContain('```css\n.card {\n    color: red;\n}\n\n```');
    expect(content.text).toContain('   ```css\n   .pill { border-radius: 999px; }\n   \n   ```');
    expect(content.text).not.toContain('High-level shader languageShader');
    expect(content.text).not.toContain('CSS.card');
    expect(content.text).not.toContain('content_copy');
    expect(content.text).not.toContain('arrow_circle_down');
    expect(content.text.match(/```/g)).toHaveLength(6);

    const rendered = document.createElement('div');
    rendered.innerHTML = content.html;
    expect(rendered.querySelectorAll('pre > code')).toHaveLength(3);
    expect(rendered.querySelector('pre > code')?.className).toBe(
      'language-high-level shader language',
    );
    expect(rendered.querySelector('li pre > code.language-css')?.textContent).toBe(
      '.pill { border-radius: 999px; }\n',
    );
  });

  it('skips React list markers and action-hidden chrome during export', () => {
    setPageUrl('https://gemini.google.com/app/abc');
    document.body.innerHTML = `<div data-chat-scrollport><article><div>
      <section data-test-id="model-response" data-turn-status="settled">
        <div data-model-response-turn-id="r_1" data-inline-copy-host>
          <div>
            <p>Intro<span data-hide-from-message-actions=""><button aria-label="View source details">source.png</button></span></p>
            <ol start="1">
              <li><div data-hide-from-message-actions=""><span>1.</span></div><div><p><span>First step</span></p></div></li>
              <li><div data-hide-from-message-actions=""><span>2.</span></div><div><p><span>Second step</span></p><ul><li><div aria-hidden="true" data-hide-from-message-actions=""><svg><circle cx="5" cy="5" r="4"></circle></svg></div><div><p><span>Sub-bullet</span></p></div></li></ul></div></li>
            </ol>
            <div data-hide-from-message-actions=""><span><button aria-label="More options" data-testid="table-more-options-button">more_horiz</button></span></div>
          </div>
        </div>
      </section>
    </div></article></div>`;

    const response = document.querySelector<HTMLElement>('section[data-test-id="model-response"]')!;
    const content =
      createContentExtractor(resolveExportAdapter()).extractAssistantContent(response);

    expect(content.text).toBe('Intro\n\n1. First step\n2. Second step\n  - Sub-bullet');
    expect(content.text).not.toContain('1. 1.');
    expect(content.text).not.toContain('2. 2.');
    expect(content.text).not.toContain('source.png');
    expect(content.text).not.toContain('more_horiz');
    expect(content.html).not.toContain('data-hide-from-message-actions');
    expect(content.html).not.toContain('<svg');
  });

  it('keeps a README with its own code fence in one exported block', () => {
    setPageUrl('https://gemini.google.com/app/abc');
    const readme = '# Demo\n\n```bash\nnpm i\n```\n\nDone';
    document.body.innerHTML = `<section data-test-id="model-response">
      <div data-model-response-turn-id="r_1">
        <div data-testid="code-block"><div><span>Markdown</span></div>
          <pre><code data-testid="code-content">${readme}</code></pre></div>
        <p>Next steps</p><ol><li><p>Run it</p></li></ol>
      </div>
    </section>`;

    const { text } = createContentExtractor(resolveExportAdapter()).extractAssistantContent(
      document.querySelector<HTMLElement>('section')!,
    );

    const blocks = marked.lexer(text).filter((token) => token.type !== 'space');
    expect(blocks.map((token) => token.type)).toEqual(['code', 'paragraph', 'list']);
    expect(blocks[0]).toMatchObject({ lang: 'markdown', text: readme });
  });
});

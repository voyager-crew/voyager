/**
 * The packaged Gemini typography plugins (chat font size; chat spacing, which
 * is line height plus paragraph spacing) retain their message selectors,
 * root-relative sizing, code scaling and spacing cascade. Their values arrive from the legacy sliders through the value
 * bindings; see `runtime/PluginHost.legacyValues.test.ts` for that path.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { elementValue } from '@/tests/pseudoElementPaint';

import { renderSettingTemplate } from '../../../manifest/sinkGuards';
import { BundledCatalogPluginSource } from '../../../sources/BundledCatalogPluginSource';
import type { PluginManifest, PluginSettings } from '../../../types';

async function packaged(id: string): Promise<PluginManifest> {
  const manifest = (await new BundledCatalogPluginSource().list()).find((m) => m.id === id);
  if (!manifest) throw new Error(`${id} is not packaged`);
  return manifest;
}

function rendered(manifest: PluginManifest, settings: PluginSettings): string {
  const css = (manifest.contributes.styles ?? []).map((style) => style.css).join('\n');
  return renderSettingTemplate(css, manifest.contributes.settings, settings);
}

/**
 * The plugin's rules with its setting custom properties resolved to the
 * values they carry, as the browser does: the `:root` block that declares
 * them goes, and each `var()` becomes its value.
 */
function resolvedRules(css: string): string {
  const declared = new Map<string, string>();
  const withoutRoot = css.replace(/:root\s*\{([^}]*)\}/, (_, body: string) => {
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      declared.set(name, value.trim());
    }
    return '';
  });
  let resolved = withoutRoot;
  for (const [name, value] of declared) resolved = resolved.replaceAll(`var(${name})`, value);
  return resolved;
}

function inject(css: string): void {
  const style = document.createElement('style');
  style.textContent = resolvedRules(css);
  document.head.append(style);
}

function messageFixture(): void {
  document.body.innerHTML = `<main>
    <user-query><span class="query-text gv-font-target">User</span><p class="query-text-line gv-font-target">Line</p><span class="gds-body-l gv-font-target">Body</span></user-query>
    <user-query-content><span class="gds-body-l gv-font-target">Content</span></user-query-content>
    <div class="user-query-bubble-with-background"><span class="gds-body-l gv-font-target">Bubble</span></div>
    <div aria-label="User message"><span class="gds-body-l gv-font-target">Aria</span></div>
    <div data-message-author-role="user"><span class="gds-body-l gv-font-target">Role</span></div>
    <model-response><message-content id="nested-parent" class="gv-font-target">
      <p id="nested-child" class="gv-font-target gv-paragraph-target">Answer</p>
      <ul class="gv-paragraph-target"><li class="gv-font-target">Item</li></ul>
      <pre class="gv-paragraph-target"><code id="code">Code</code></pre>
      <table class="gv-paragraph-target"><tbody><tr><td class="gv-font-target">Cell</td><th class="gv-font-target">Heading</th></tr></tbody></table>
      <blockquote class="gv-paragraph-target">Quote</blockquote>
      <div class="code-container gv-paragraph-target">Code block</div>
    </message-content></model-response>
    <div class="response-content gv-font-target">Response</div>
    <div class="response-container"><div class="markdown-main-panel gv-font-target">Panel</div></div>
    <div data-message-author-role="assistant"><div class="markdown gv-font-target">Assistant</div></div>
    <div data-message-author-role="model"><div class="markdown gv-font-target">Model</div></div>
  </main>`;
}

/** Gemini's React interface, per the reporter's picks in #1113 (hashed classes left out). */
function reactMessageFixture(): void {
  document.body.innerHTML = `<div data-chat-scrollport><div role="presentation"><article><div><div data-testid="latest-turn-exchange">
    <section data-test-id="user-query"><div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content">
      <p id="user-p">Hi</p>
    </div></div></section>
    <section data-test-id="model-response">
      <div data-model-response-turn-id data-inline-copy-host><div><div data-inline-copy-host><div>
        <h2 id="reply-heading"><span id="reply-heading-span">Title</span></h2>
        <p id="reply-p"><span id="reply-span">Hello</span> <code id="reply-code"><span id="reply-code-span">x</span></code></p>
        <ul id="reply-ul"><li id="reply-li">Item <code><span id="reply-li-code-span">y</span></code></li></ul>
        <pre id="reply-pre"><code>z</code></pre>
        <table id="reply-table"><tbody><tr><td id="reply-td"><span id="reply-td-span">Cell</span></td></tr></tbody></table>
      </div></div></div></div>
      <div role="toolbar" data-testid="chat-response-action-bar"><span id="toolbar-span">Copy</span></div>
    </section>
  </div></div></article></div></div>
  <div data-chat-composer-dock><form><div role="textbox" data-test-id="prompt-input" data-lexical-editor="true"><p id="composer-p"><br></p></div></form></div>`;
}

let fontSize: PluginManifest;
let spacing: PluginManifest;

beforeEach(async () => {
  fontSize = await packaged('voyager.gemini-chat-font-size');
  spacing = await packaged('voyager.gemini-chat-line-height');
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('Gemini typography plugins', () => {
  it('scales a nested Angular message and its code once, regardless of wrapper depth', () => {
    messageFixture();
    const parent = document.getElementById('nested-parent')!;
    const nested = document.createElement('div');
    nested.className = 'markdown markdown-main-panel gv-font-target';
    nested.append(...parent.childNodes);
    parent.append(nested);
    for (const size of [80, 100, 123, 150]) {
      document.head.replaceChildren();
      inject(rendered(fontSize, { fontSize: size }));
      for (const target of document.querySelectorAll('.gv-font-target')) {
        expect(elementValue(target, 'font-size')).toBe(`calc(${size / 100}rem)`);
      }
      for (const target of document.querySelectorAll('pre, code')) {
        expect(elementValue(target, 'font-size')).toBe(`calc(${(size * 0.875) / 100}rem)`);
      }
    }
  });

  it('applies line height to message and code text and spacing to markdown blocks', () => {
    messageFixture();
    for (const [lineHeight, paragraphSpacing] of [
      [120, 0],
      [160, 12],
      [185, 24],
    ]) {
      inject(
        rendered(spacing, { lineHeight, paragraphSpacing }).replaceAll(
          `calc(var(--gv-chat-line-height) / 100)`,
          String(lineHeight / 100),
        ),
      );
      for (const target of document.querySelectorAll('.gv-font-target, #code')) {
        expect(elementValue(target, 'line-height')).toBe(String(lineHeight / 100));
      }
      for (const target of document.querySelectorAll('.gv-paragraph-target')) {
        expect(elementValue(target, 'margin-top')).toBe(`${paragraphSpacing}px`);
        expect(elementValue(target, 'margin-bottom')).toBe(`${paragraphSpacing}px`);
      }
    }
  });

  it('sizes and spaces the React interface turns without compounding nested spans (#1113)', () => {
    reactMessageFixture();
    const byId = (id: string) => document.getElementById(id)!;
    for (const size of [80, 100, 150]) {
      document.head.innerHTML = '';
      inject(rendered(fontSize, { fontSize: size }));
      // 1rem × the size, as the CSS engine resolves it.
      const expected = `calc(${size / 100}rem)`;
      // The user paragraph, and the reply paragraph, list, cell and the text spans inside them.
      for (const id of [
        'user-p',
        'reply-p',
        'reply-span',
        'reply-li',
        'reply-td',
        'reply-td-span',
      ]) {
        expect(elementValue(byId(id), 'font-size'), id).toBe(expected);
        expect(elementValue(byId(id), 'line-height'), id).toBe('1.6');
      }
      // Code, including a highlighting span inside a list item, keeps the code size.
      for (const id of ['reply-code', 'reply-code-span', 'reply-li-code-span']) {
        expect(elementValue(byId(id), 'font-size'), id).toBe(`calc(${(size * 0.875) / 100}rem)`);
      }
      // Headings, the action bar and the composer keep Gemini's sizes.
      for (const id of ['reply-heading', 'reply-heading-span', 'toolbar-span', 'composer-p']) {
        expect(elementValue(byId(id), 'font-size'), id).toBeNull();
      }
    }

    document.head.innerHTML = '';
    inject(
      rendered(spacing, { lineHeight: 185, paragraphSpacing: 12 }).replaceAll(
        `calc(var(--gv-chat-line-height) / 100)`,
        '1.85',
      ),
    );
    for (const id of [
      'user-p',
      'reply-p',
      'reply-span',
      'reply-li',
      'reply-td-span',
      'reply-code',
    ]) {
      expect(elementValue(byId(id), 'line-height'), id).toBe('1.85');
    }
    for (const id of ['reply-p', 'reply-ul', 'reply-pre', 'reply-table']) {
      expect(elementValue(byId(id), 'margin-top'), id).toBe('12px');
      expect(elementValue(byId(id), 'margin-bottom'), id).toBe('12px');
    }
    expect(elementValue(byId('toolbar-span'), 'line-height')).toBeNull();
    expect(elementValue(byId('composer-p'), 'line-height')).toBeNull();
  });

  it.each([true, false])('keeps spacing in control when font size loads first: %s', (fontFirst) => {
    const font = rendered(fontSize, { fontSize: 120 });
    const line = rendered(spacing, { lineHeight: 185, paragraphSpacing: 12 }).replaceAll(
      'calc(var(--gv-chat-line-height) / 100)',
      '1.85',
    );
    for (const css of fontFirst ? [font, line] : [line, font]) inject(css);
    messageFixture();
    for (const el of document.querySelectorAll('.gv-font-target, pre, code'))
      expect(elementValue(el, 'line-height')).toBe('1.85');
    reactMessageFixture();
    for (const el of document.querySelectorAll('#user-p, #reply-span, #reply-td, #reply-code-span'))
      expect(elementValue(el, 'line-height')).toBe('1.85');
  });
});

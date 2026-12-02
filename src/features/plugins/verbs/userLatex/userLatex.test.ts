import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { textWithLatexSource } from '@/core/utils/userLatexSource';
import { turnSummary } from '@/features/timeline/adapters/catalog/turnHash';
import { chatgptExtractUserText } from '@/pages/content/export/adapter/platform/chatgpt';
import { _resetUserLatexKatexLoader } from '@/pages/content/userLatex';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { PluginScope } from '../../runtime/pluginScope';
import type { SiteAdapter } from '../../types';
import {
  activateUserLatex,
  holdKatex,
  renderToString,
  rendered,
} from './__tests__/userLatexTestHarness';
import { type UserLatexParams, userLatexPrimitive } from './index';

vi.mock('katex', () => ({ default: { renderToString } }));

/** ChatGPT's prompt bubble as measured live (see chatgptThreadFixture). */
function chatgptMessage(text: string): HTMLElement {
  const item = document.createElement('div');
  item.setAttribute('data-turn-key', `k${document.querySelectorAll('[data-turn-key]').length}`);
  item.innerHTML =
    '<div data-user-message-bubble="true"><div data-search-result-target=""><div><div dir="auto"></div></div></div></div>';
  item.querySelector('[dir="auto"]')!.textContent = text;
  document.querySelector('main')!.append(item);
  return item.querySelector<HTMLElement>('[data-user-message-bubble]')!;
}

/** Claude's user message: one paragraph per line. */
function claudeMessage(text: string): HTMLElement {
  const message = document.createElement('div');
  message.setAttribute('data-testid', 'user-message');
  const paragraph = document.createElement('p');
  paragraph.className = 'whitespace-pre-wrap';
  paragraph.textContent = text;
  message.append(paragraph);
  document.querySelector('main')!.append(message);
  return message;
}

const sites = [
  { adapter: requireBundledSiteAdapter('chatgpt'), message: chatgptMessage },
  { adapter: requireBundledSiteAdapter('claude'), message: claudeMessage },
];

let scope: PluginScope;

function activate(adapter: SiteAdapter, params: UserLatexParams = {}, into: PluginScope = scope) {
  return activateUserLatex(into, adapter, params);
}

beforeEach(() => {
  _resetUserLatexKatexLoader();
  renderToString.mockClear();
  document.body.innerHTML =
    '<main></main><form><div data-composer-markdown contenteditable="true"></div></form>';
  scope = new PluginScope();
});

afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
  document.body.className = '';
});

describe('userLatex primitive', () => {
  it('accepts an optional turn selector and rejects anything else', () => {
    expect(userLatexPrimitive.validateParams(undefined)).toEqual({ success: true, data: {} });
    expect(userLatexPrimitive.validateParams({ turn: '.mine' })).toEqual({
      success: true,
      data: { turn: '.mine' },
    });
    expect(userLatexPrimitive.validateParams({ turn: ' ' }).success).toBe(false);
    expect(userLatexPrimitive.validateParams({ selector: '.mine' }).success).toBe(false);
    expect(userLatexPrimitive.validateParams([]).success).toBe(false);
  });

  it('accepts a leaf or turn unit and rejects any other', () => {
    for (const unit of ['leaf', 'turn']) {
      expect(userLatexPrimitive.validateParams({ unit })).toEqual({
        success: true,
        data: { unit },
      });
    }
    for (const unit of ['line', '', 1, null]) {
      expect(userLatexPrimitive.validateParams({ unit })).toEqual({
        success: false,
        error: [{ path: 'params.unit', message: 'must be "leaf" or "turn"' }],
      });
    }
  });

  it('restores only its own rendered lines when one of two user LaTeX plugins turns off', async () => {
    const first = claudeMessage('first $a$');
    first.classList.add('one');
    const second = claudeMessage('second $b$');
    second.classList.add('two');
    const both = claudeMessage('both $c$');
    both.classList.add('one', 'two');
    const other = new PluginScope();
    activate(sites[1].adapter, { turn: '.one' });
    await vi.waitFor(() => expect(rendered(first)).toHaveLength(1));
    await vi.waitFor(() => expect(rendered(both)).toHaveLength(1));
    activate(sites[1].adapter, { turn: '.two' }, other);
    await vi.waitFor(() => expect(rendered(second)).toHaveLength(1));
    // A line both match stays with the plugin that took it first.
    const holder = (message: Element) =>
      message.querySelector('p')!.getAttribute('data-user-latex-owner');
    expect(holder(both)).toBe(holder(first));
    expect(holder(second)).not.toBe(holder(first));

    await other.dispose();

    expect(second.textContent).toBe('second $b$');
    expect(rendered(first)).toHaveLength(1);
    expect(rendered(both)).toHaveLength(1);
    await scope.dispose();
    expect(first.textContent).toBe('first $a$');
    expect(both.textContent).toBe('both $c$');
  });

  it('a ChatGPT user message shows $I_3$ as rendered math', async () => {
    const bubble = chatgptMessage('这个 $I_3$ 是单位矩阵吗?');
    const { count } = activate(sites[0].adapter);

    await vi.waitFor(() => expect(rendered(bubble)).toHaveLength(1));
    expect(renderToString).toHaveBeenCalledWith(
      'I_3',
      expect.objectContaining({ displayMode: false }),
    );
    expect(bubble.textContent).toBe('这个 I_3 是单位矩阵吗?');
    expect(count()).toBe(1);
  });

  it("a message still renders under Voyager's own page classes", async () => {
    document.body.className = 'gv-rtl gv-plugin-chatgpt-reading-width';
    const bubble = chatgptMessage('$x$');
    activate(sites[0].adapter);

    await vi.waitFor(() => expect(rendered(bubble)).toHaveLength(1));
  });

  it('leaves text inside an aria-hidden part of a message raw', async () => {
    const bubble = chatgptMessage('shown $x$');
    const hidden = document.createElement('div');
    hidden.setAttribute('aria-hidden', 'true');
    hidden.innerHTML = '<span>hidden $y$</span>';
    bubble.append(hidden);
    activate(sites[0].adapter);

    await vi.waitFor(() => expect(rendered(bubble)).toHaveLength(1));
    expect(hidden.textContent).toBe('hidden $y$');
  });

  it('renders math in a ChatGPT message that collapse already folded', async () => {
    const bubble = chatgptMessage('$x^2$');
    bubble.classList.add('gv-collapse-1', 'gv-collapse-1-collapsed');
    activate(sites[0].adapter);

    await vi.waitFor(() => expect(rendered(bubble)).toHaveLength(1));
  });

  it.each(sites)('renders a user message that arrives later on $adapter.label', async (site) => {
    activate(site.adapter);
    const message = site.message('Display: $$\\sum_i x_i$$');

    await vi.waitFor(() => expect(rendered(message)).toHaveLength(1));
    expect(renderToString).toHaveBeenCalledWith(
      '\\sum_i x_i',
      expect.objectContaining({ displayMode: true }),
    );
  });

  it('the ChatGPT composer is never rendered', async () => {
    const composer = document.querySelector<HTMLElement>('[data-composer-markdown]')!;
    composer.innerHTML = '<p>draft $x^2$</p>';
    // Even a composer that sits inside a user turn, as an inline edit does.
    const bubble = chatgptMessage('');
    bubble.querySelector('[dir="auto"]')!.innerHTML =
      '<textarea>edit $y$</textarea><div contenteditable="true">edit $z$</div>';
    const sent = chatgptMessage('sent $w$');
    activate(sites[0].adapter);

    await vi.waitFor(() => expect(rendered(sent)).toHaveLength(1));
    expect(composer.innerHTML).toBe('<p>draft $x^2$</p>');
    expect(bubble.querySelector('textarea')!.textContent).toBe('edit $y$');
    expect(bubble.querySelector('[contenteditable]')!.textContent).toBe('edit $z$');
    expect(renderToString).toHaveBeenCalledTimes(1);
  });

  it('a dollar amount like $5 and $10 is left as text', async () => {
    const prices = chatgptMessage('It costs $5 and $10 later');
    const math = chatgptMessage('and $x$');
    activate(sites[0].adapter);

    await vi.waitFor(() => expect(rendered(math)).toHaveLength(1));
    expect(rendered(prices)).toHaveLength(0);
    expect(prices.textContent).toBe('It costs $5 and $10 later');
  });

  it('turning the plugin off restores the original text', async () => {
    const bubble = chatgptMessage('Is $I_3$ the identity?');
    const textNode = bubble.querySelector('[dir="auto"]')!.firstChild;
    activate(sites[0].adapter);
    await vi.waitFor(() => expect(rendered(bubble)).toHaveLength(1));

    await scope.dispose();

    const holder = bubble.querySelector<HTMLElement>('[dir="auto"]')!;
    expect(holder.textContent).toBe('Is $I_3$ the identity?');
    // The host's own text node goes back, so its framework still owns what it renders.
    expect(holder.firstChild).toBe(textNode);
    expect(holder.attributes).toHaveLength(1);
  });

  it('a rendered ChatGPT message keeps its timeline id, export text and send text', async () => {
    const bubble = chatgptMessage('Is $I_3$ the identity?');
    const before = turnSummary(bubble);
    activate(sites[0].adapter);
    await vi.waitFor(() => expect(rendered(bubble)).toHaveLength(1));

    expect(turnSummary(bubble)).toBe(before);
    expect(textWithLatexSource(bubble)).toBe('Is $I_3$ the identity?');
    const exported: string[] = [];
    chatgptExtractUserText(document.querySelectorAll('.none'), exported, bubble);
    expect(exported).toEqual(['Is $I_3$ the identity?']);
  });
  it('an edited ChatGPT message is read with its new text', async () => {
    const bubble = chatgptMessage('original $x$');
    const holder = bubble.querySelector<HTMLElement>('[dir="auto"]')!;
    activate(sites[0].adapter);
    await vi.waitFor(() => expect(rendered(bubble)).toHaveLength(1));

    // React writes the edited text over the same element, replacing our rendering.
    holder.textContent = 'edited $y$';

    expect(turnSummary(bubble)).toBe('edited $y$');
    const exported: string[] = [];
    chatgptExtractUserText(document.querySelectorAll('.none'), exported, bubble);
    expect(exported).toEqual(['edited $y$']);
    // The edit renders on the next pass and keeps reading as its own source.
    await vi.waitFor(() => expect(rendered(bubble)).toHaveLength(1));
    expect(renderToString).toHaveBeenLastCalledWith('y', expect.anything());
    expect(textWithLatexSource(bubble)).toBe('edited $y$');
  });

  it('a message that turns into an editor while KaTeX loads is left alone', async () => {
    const release = holdKatex();
    const bubble = chatgptMessage('edit $x$');
    const holder = bubble.querySelector<HTMLElement>('[dir="auto"]')!;
    activate(sites[0].adapter);

    // Same textContent, but now an editor the user is typing in.
    holder.innerHTML = '<textarea>edit $x$</textarea>';
    const editor = holder.querySelector('textarea')!;
    release();

    // Settled either way: rendered over the editor, or given up for a later pass.
    await vi.waitFor(() =>
      expect(
        holder.dataset.userLatexOriginal !== undefined ||
          holder.dataset.userLatexProcessed === undefined,
      ).toBe(true),
    );
    expect(holder.firstChild).toBe(editor);
    expect(editor.isConnected).toBe(true);
    expect(rendered(bubble)).toHaveLength(0);
  });

  it('a turn inside an editable field is never rendered', async () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.innerHTML = '<div class="mine"><span>draft $x$</span></div>';
    document.querySelector('main')!.append(editor);
    const sent = claudeMessage('sent $w$');
    sent.classList.add('mine');
    // Claude's composer selector names only its chat-input editor, not this field.
    activate(sites[1].adapter, { turn: '.mine' });

    await vi.waitFor(() => expect(rendered(sent)).toHaveLength(1));
    expect(editor.innerHTML).toBe('<div class="mine"><span>draft $x$</span></div>');
    expect(renderToString).toHaveBeenCalledTimes(1);
  });
});

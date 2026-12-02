import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { textWithLatexSource } from '@/core/utils/userLatexSource';
import {
  renderQuotedUserMessages,
  startRenderedQuoteStyling,
} from '@/pages/content/quoteReply/renderedQuotes';
import { _resetUserLatexKatexLoader } from '@/pages/content/userLatex';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import geminiManifest from '../../catalog/sites/gemini/plugins/user-latex/plugin.json';
import { PluginScope } from '../../runtime/pluginScope';
import type { SiteAdapter } from '../../types';
import {
  activateUserLatex,
  holdKatex,
  renderToString,
  rendered,
} from './__tests__/userLatexTestHarness';
import type { UserLatexParams } from './index';

vi.mock('katex', () => ({ default: { renderToString } }));

let scope: PluginScope;

function activate(adapter: SiteAdapter, params: UserLatexParams = {}, into: PluginScope = scope) {
  return activateUserLatex(into, adapter, params);
}

beforeEach(() => {
  _resetUserLatexKatexLoader();
  renderToString.mockClear();
  document.body.innerHTML = '<main></main>';
  scope = new PluginScope();
});

afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
});

/** Gemini's sent message, one `p.query-text-line` per line (see `pages/content/userLatex`). */
function geminiMessage(...lines: string[]): HTMLElement {
  const query = document.createElement('user-query');
  query.innerHTML =
    '<span class="user-query-bubble-with-background"><span class="horizontal-container">' +
    '<div class="query-text gds-body-l"><span class="cdk-visually-hidden">You said</span></div>' +
    '</span></span>';
  const text = query.querySelector('.query-text')!;
  for (const line of lines) {
    const p = document.createElement('p');
    p.className = 'query-text-line';
    p.textContent = line;
    text.append(p);
  }
  document.querySelector('main')!.append(query);
  return query;
}

describe('userLatex on Gemini', () => {
  const gemini = requireBundledSiteAdapter('gemini');
  const params = geminiManifest.contributes.domOps[0].params as UserLatexParams;
  const linesOf = (message: Element) =>
    Array.from(message.querySelectorAll<HTMLElement>('p.query-text-line'));
  const markers = (element: Element) => element.querySelectorAll('.gv-rendered-quote-marker');

  it('renders each line whole and keeps its source for export and the timeline', async () => {
    const message = geminiMessage('Euler: $e^{i\\pi}+1=0$', 'plain line', 'costs $5');
    const [math, plain, price] = linesOf(message);
    activate(gemini, params);

    await vi.waitFor(() => expect(rendered(math)).toHaveLength(1));
    // Export reads each line's own source attribute, the timeline the turn's text.
    expect(math.dataset.userLatexOriginal).toBe('Euler: $e^{i\\pi}+1=0$');
    expect(textWithLatexSource(message)).toBe('You saidEuler: $e^{i\\pi}+1=0$plain linecosts $5');
    expect(rendered(plain)).toHaveLength(0);
    expect(price.textContent).toBe('costs $5');

    await scope.dispose();
    expect(math.textContent).toBe('Euler: $e^{i\\pi}+1=0$');
    expect(linesOf(message).every((line) => line.attributes.length === 1)).toBe(true);
  });

  it('renders a line Gemini hides from screen readers behind its visually hidden copy', async () => {
    // Gemini's Angular bubble as measured live (#1130).
    const query = document.createElement('user-query');
    query.innerHTML =
      '<div class="query-text gds-body-l" dir="ltr">' +
      '<h5 class="cdk-visually-hidden screen-reader-user-query-label">You said 公式渲染测试：$Wx$</h5>' +
      '<p dir="auto" class="query-text-line" aria-hidden="true"><span>公式渲染测试：$Wx$</span></p>' +
      '</div>';
    document.querySelector('main')!.append(query);
    const [line] = linesOf(query);
    const { count } = activate(gemini, params);

    await vi.waitFor(() => expect(line.querySelectorAll('.gv-user-latex-inline')).toHaveLength(1));
    expect(line.dataset.userLatexOriginal).toBe('公式渲染测试：$Wx$');
    expect(renderToString).toHaveBeenCalledWith('Wx', expect.anything());
    expect(count()).toBe(1);
    expect(query.querySelector('h5')!.textContent).toBe('You said 公式渲染测试：$Wx$');
  });

  it('renders nothing into a line Gemini detached while KaTeX loaded once the plugin turned off', async () => {
    const [line] = linesOf(geminiMessage('detached $x$'));
    const release = holdKatex();
    activate(gemini, params);
    expect(line.hasAttribute('data-user-latex-owner')).toBe(true);

    line.remove();
    await scope.dispose();
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(rendered(line)).toHaveLength(0);
    expect(line.textContent).toBe('detached $x$');
    expect(line.attributes).toHaveLength(1);
  });

  it('lets the next activation render a line Gemini detached and re-inserted around a turn-off', async () => {
    const message = geminiMessage('moved $y$');
    const [line] = linesOf(message);
    const text = line.parentElement!;
    activate(gemini, params);
    await vi.waitFor(() => expect(rendered(line)).toHaveLength(1));
    const first = line.getAttribute('data-user-latex-owner');

    line.remove();
    await scope.dispose();
    expect(line.textContent).toBe('moved $y$');
    expect(line.attributes).toHaveLength(1);
    text.append(line);

    scope = new PluginScope();
    activate(gemini, params);
    await vi.waitFor(() => expect(rendered(line)).toHaveLength(1));
    expect(line.getAttribute('data-user-latex-owner')).not.toBe(first);
  });

  it('renders the edited text after Gemini repaints a line', async () => {
    const [line] = linesOf(geminiMessage('original $x$'));
    activate(gemini, params);
    await vi.waitFor(() => expect(rendered(line)).toHaveLength(1));

    line.textContent = 'edited $y$';

    await vi.waitFor(() => expect(line.dataset.userLatexOriginal).toBe('edited $y$'));
    expect(rendered(line)).toHaveLength(1);
    expect(renderToString).toHaveBeenLastCalledWith('y', expect.anything());
  });

  it('renders a quoted user line and keeps its quote marker', async () => {
    const message = geminiMessage('> quoted $x$', 'reply $y$');
    renderQuotedUserMessages();
    const [quoted, reply] = linesOf(message);
    expect(quoted.classList.contains('gv-rendered-quote-line')).toBe(true);
    expect(markers(quoted)).toHaveLength(1);
    activate(gemini, params);

    await vi.waitFor(() => expect(rendered(quoted)).toHaveLength(1));
    await vi.waitFor(() => expect(rendered(reply)).toHaveLength(1));
    expect(quoted.dataset.userLatexOriginal).toBe('> quoted $x$');
    // Quote styling puts its marker back over the rendered line.
    renderQuotedUserMessages();
    expect(markers(quoted)).toHaveLength(1);
    expect(rendered(quoted)).toHaveLength(1);
    expect(textWithLatexSource(quoted)).toBe('> quoted $x$');
  });

  it.each([
    ['user LaTeX', 'quote styling'],
    ['quote styling', 'user LaTeX'],
  ])('puts a quoted line back whole when %s turns off before %s', async (firstOff) => {
    const message = geminiMessage('> quoted $x$');
    const stopQuotes = startRenderedQuoteStyling();
    const [quoted] = linesOf(message);
    activate(gemini, params);
    await vi.waitFor(() => expect(rendered(quoted)).toHaveLength(1));
    renderQuotedUserMessages();
    expect(markers(quoted)).toHaveLength(1);

    if (firstOff === 'user LaTeX') {
      await scope.dispose();
      stopQuotes();
    } else {
      stopQuotes();
      await scope.dispose();
    }

    expect(quoted.textContent).toBe('> quoted $x$');
    expect(quoted.children).toHaveLength(0);
    expect(quoted.className).toBe('query-text-line');
    expect(quoted.attributes).toHaveLength(1);
    expect(message.querySelector('[class^="gv-"], [class*=" gv-"]')).toBeNull();
  });

  describe('with a leaf plugin and a whole-line plugin on one line', () => {
    type Unit = 'leaf' | 'turn';
    const SOURCE = 'bare $y$ $x$';
    // A local plugin renders leaves (its default unit); the official one renders whole lines.
    const paramsFor: Record<Unit, UserLatexParams> = { leaf: {}, turn: params };
    /** Formulas a unit draws on the line: the leaf only reaches the one in the link. */
    const drawnBy: Record<Unit, number> = { leaf: 1, turn: 2 };
    const OWNER = 'data-user-latex-owner';
    const others: PluginScope[] = [];

    afterEach(async () => {
      await Promise.all(others.splice(0).map((other) => other.dispose()));
    });

    /** Gemini's line with a formula inside a link, so only its link is a leaf. */
    function mixedLine(): { line: HTMLElement; link: HTMLElement } {
      const [line] = linesOf(geminiMessage(''));
      line.innerHTML = 'bare $y$ <a href="#x">$x$</a>';
      return { line, link: line.querySelector('a')! };
    }

    function start(unit: Unit): PluginScope {
      const into = new PluginScope();
      others.push(into);
      activate(gemini, paramsFor[unit], into);
      return into;
    }

    /** Past the observer's rescan, so a plugin that held back has had its second look. */
    const afterRescan = () => new Promise((resolve) => setTimeout(resolve, 400));

    it.each<[Unit, Unit, Unit]>([
      ['leaf', 'turn', 'leaf'],
      ['leaf', 'turn', 'turn'],
      ['turn', 'leaf', 'turn'],
      ['turn', 'leaf', 'leaf'],
    ])(
      'keeps the line source whole when the %s plugin starts before the %s one and the %s one stops first',
      async (first, second, stopsFirst) => {
        const { line, link } = mixedLine();
        const scopes = { [first]: start(first) } as Record<Unit, PluginScope>;
        await vi.waitFor(() => expect(rendered(line)).toHaveLength(drawnBy[first]));
        scopes[second] = start(second);
        await afterRescan();

        // The second plugin takes nothing over or under the first one's claim.
        expect(textWithLatexSource(line)).toBe(SOURCE);
        expect(rendered(line)).toHaveLength(drawnBy[first]);
        expect(
          new Set(
            Array.from(line.parentElement!.querySelectorAll(`[${OWNER}]`), (el) =>
              el.getAttribute(OWNER),
            ),
          ).size,
        ).toBe(1);

        const remaining: Unit = stopsFirst === first ? second : first;
        await scopes[stopsFirst].dispose();
        // Once the first lets go, the other renders the line its own way.
        await vi.waitFor(() => expect(rendered(line)).toHaveLength(drawnBy[remaining]));
        expect(textWithLatexSource(line)).toBe(SOURCE);
        if (remaining === 'turn') expect(line.dataset.userLatexOriginal).toBe(SOURCE);

        await scopes[remaining].dispose();
        expect(line.textContent).toBe(SOURCE);
        expect(line.querySelector('a')).toBe(link);
        expect(line.parentElement!.querySelector(`[${OWNER}]`)).toBeNull();
      },
    );

    it.each<[Unit, Unit]>([
      ['leaf', 'turn'],
      ['turn', 'leaf'],
    ])(
      'leaves the line alone while the %s plugin waits for KaTeX and the %s one starts',
      async (first, second) => {
        const release = holdKatex();
        const { line, link } = mixedLine();
        const [held, spared] = first === 'leaf' ? [link, line] : [line, link];
        const firstScope = start(first);
        expect(held.hasAttribute(OWNER)).toBe(true);

        const secondScope = start(second);
        // A claim still waiting for KaTeX counts: the other plugin keeps out.
        expect(spared.hasAttribute(OWNER)).toBe(false);
        release();
        await vi.waitFor(() => expect(rendered(line)).toHaveLength(drawnBy[first]));
        await afterRescan();
        expect(spared.hasAttribute(OWNER)).toBe(false);
        expect(textWithLatexSource(line)).toBe(SOURCE);

        await firstScope.dispose();
        await vi.waitFor(() => expect(rendered(line)).toHaveLength(drawnBy[second]));
        expect(textWithLatexSource(line)).toBe(SOURCE);
        if (second === 'turn') expect(line.dataset.userLatexOriginal).toBe(SOURCE);

        await secondScope.dispose();
        expect(line.textContent).toBe(SOURCE);
        expect(line.querySelector('a')).toBe(link);
      },
    );
  });
});

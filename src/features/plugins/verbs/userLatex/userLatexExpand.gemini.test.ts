/**
 * #1195: a short message whose rendered math is taller than Gemini's collapse threshold could
 * never be expanded. The fixture models Gemini's `user-query-content` collapse logic as read from
 * its bundle (2026-12) and measured live:
 *
 * - After every render and on every resize Gemini measures the message: taller than 5 lines is
 *   "overflowing". Overflowing collapses it unless the user expanded it; not overflowing clears
 *   both the collapse and the user's expansion.
 * - Expand sets the expansion and swaps the bubble's template branch, so the bubble and every
 *   line are rebuilt from the raw text and measured again at once.
 *
 * Raw, the message fits, so Expand's re-measure forgets it; KaTeX then makes it taller, and the
 * resize collapses it again.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GEMINI_USER_LATEX_FITS_ATTRIBUTE } from '@/core/gemini/math/userLatex';
import { textWithLatexSource } from '@/core/utils/userLatexSource';
import { _resetUserLatexKatexLoader } from '@/pages/content/userLatex';
import { readContentStyle } from '@/tests/contentStyle';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import geminiManifest from '../../catalog/sites/gemini/plugins/user-latex/plugin.json';
import { PluginScope } from '../../runtime/pluginScope';
import {
  activateUserLatex,
  renderToString,
  rendered,
  rescan,
} from './__tests__/userLatexTestHarness';
import type { UserLatexParams } from './index';

vi.mock('katex', () => ({ default: { renderToString } }));

const MAX_LINES = 5;
const ROW = 24;
/** Gemini's own rules (jsdom applies neither specificity nor `!important`, only order). */
const GEMINI_STYLES =
  '.query-text { line-height: 24px; overflow: hidden; }' +
  '.query-text.collapsed { display: -webkit-box; max-height: 96px; }' +
  '.luminous-toggle-container { display: block; }';

/** The prompt from the report: two lines, each with display math. */
const PROMPT = [
  '确实，$$\\text{Indices} = \\text{TopK}(h(x), K)$$ 是怎么传梯度的？',
  '$$y = \\sum_{i \\in \\text{Indices}} \\alpha_i \\cdot E_i(x)$$ 又是怎么做到让没选中的专家的 $E_i(x)$ 不参与计算的？',
];

interface GeminiTurn {
  host: HTMLElement;
  text(): HTMLElement;
  lines(): HTMLElement[];
  bubble(): HTMLElement;
  expandButton(): HTMLButtonElement | null;
  /** Gemini's in-place edit: the same host, its lines rebuilt from the new text. */
  edit(lines: readonly string[]): void;
  /** Gemini's first measurement, for a turn mounted with `measured: false`. */
  measure(): void;
  /** Whether Gemini's clamp hides part of the message, by the page's computed styles. */
  clipped(): boolean;
  /** Whether a visible control offers to expand the message. */
  offersExpand(): boolean;
  stop(): void;
}

interface TurnOptions {
  /** False: not measured yet, so no toggle even on a long message. */
  readonly measured?: boolean;
  /** False: not laid out (a hidden turn), every box zero. */
  readonly laidOut?: boolean;
}

/**
 * Gemini's `user-query-content`, as read from its bundle and measured live: overflowing (taller
 * than five rows) collapses the message unless the user expanded it; fitting clears both.
 * Expand swaps the template branch, rebuilding every line from the raw text, measured at once.
 */
function mountGeminiTurn(
  initial: readonly string[],
  { measured = true, laidOut = true }: TurnOptions = {},
): GeminiTurn {
  const host = document.createElement('user-query');
  host.innerHTML =
    '<user-query-content class="enable-luminous-fast-follows" _nghost-x=""></user-query-content>';
  const content = host.firstElementChild!;
  document.querySelector('main')!.append(host);
  let raw = initial;
  let collapsed = false;
  let expanded = false;
  let overflowing = false;
  let branch: 'plain' | 'expanded' | null = null;
  let resize: MutationObserver | null = null;

  const text = () => host.querySelector<HTMLElement>('.query-text')!;
  const bubble = () => host.querySelector<HTMLElement>('.user-query-bubble-with-background')!;
  /** jsdom has no layout: a line is one row, a display formula three more. */
  const rows = () =>
    Array.from(text().querySelectorAll('p')).reduce(
      (sum, line) => sum + 1 + 3 * line.querySelectorAll('.gv-user-latex-display').length,
      0,
    );
  const paint = () => {
    bubble().classList.toggle('luminous-collapsed', collapsed && overflowing);
    text().classList.toggle('collapsed', collapsed && overflowing);
    host.querySelector('.luminous-toggle-container')?.remove();
    if (!overflowing) return;
    const toggle = document.createElement('div');
    toggle.className = 'luminous-toggle-container';
    toggle.innerHTML =
      '<div class="luminous-expand-fade"></div>' +
      `<button data-test-id="luminous-expand-button" aria-label="${collapsed ? 'Expand' : 'Collapse'}"></button>`;
    toggle.querySelector('button')!.addEventListener('click', () => {
      expanded = collapsed;
      collapsed = !collapsed;
      render();
    });
    bubble().after(toggle);
  };
  const onMeasure = () => {
    overflowing = rows() > MAX_LINES;
    if (overflowing) {
      if (!expanded) collapsed = true;
    } else {
      collapsed = false;
      expanded = false;
    }
    render();
  };
  const build = () => {
    resize?.disconnect();
    content.innerHTML =
      `<span class="user-query-bubble-with-background${expanded ? ' luminous-expanded' : ''}" _ngcontent-x="">` +
      '<span class="horizontal-container"><div class="query-text gds-body-l">' +
      '<h5 class="cdk-visually-hidden screen-reader-user-query-label">You said</h5>' +
      '</div></span></span>';
    const box = text();
    Object.defineProperty(box, 'scrollHeight', { get: () => (laidOut ? rows() * ROW : 0) });
    Object.defineProperty(box, 'clientHeight', {
      get: () => (!laidOut ? 0 : box.classList.contains('collapsed') ? 4 * ROW : rows() * ROW),
    });
    for (const line of raw) {
      const p = document.createElement('p');
      p.className = 'query-text-line';
      p.textContent = line;
      box.append(p);
    }
  };
  const observe = () => {
    // A ResizeObserver on the text; jsdom stands it in with content changes.
    resize = new MutationObserver(onMeasure);
    resize.observe(text(), { childList: true, subtree: true, characterData: true });
  };
  function render(): void {
    const next = expanded ? 'expanded' : 'plain';
    if (next === branch) return paint();
    branch = next;
    build();
    // Measured right after the new view renders, before any other script runs.
    paint();
    onMeasure();
    observe();
  }
  if (measured) render();
  else {
    branch = 'plain';
    build();
    paint();
  }

  return {
    host,
    text,
    bubble,
    lines: () => Array.from(host.querySelectorAll<HTMLElement>('p.query-text-line')),
    expandButton: () =>
      host.querySelector<HTMLButtonElement>('[data-test-id="luminous-expand-button"]'),
    edit: (lines) => {
      raw = lines;
      expanded = false;
      branch = null;
      render();
    },
    measure: () => {
      onMeasure();
      observe();
    },
    clipped: () =>
      getComputedStyle(text()).display === '-webkit-box' ||
      getComputedStyle(text()).maxHeight === '96px',
    offersExpand: () => {
      const toggle = host.querySelector<HTMLElement>('.luminous-toggle-container');
      return (
        toggle !== null &&
        getComputedStyle(toggle).display !== 'none' &&
        toggle.querySelector('button')?.getAttribute('aria-label') === 'Expand'
      );
    },
    stop: () => resize?.disconnect(),
  };
}

describe('userLatex on a Gemini message Gemini can collapse (#1195)', () => {
  const gemini = requireBundledSiteAdapter('gemini');
  const params = geminiManifest.contributes.domOps[0].params as UserLatexParams;
  let scope: PluginScope;
  const turns: GeminiTurn[] = [];
  const mount = (raw: readonly string[], options?: TurnOptions) => {
    const turn = mountGeminiTurn(raw, options);
    turns.push(turn);
    return turn;
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    _resetUserLatexKatexLoader();
    renderToString.mockClear();
    document.head.innerHTML = `<style>${GEMINI_STYLES}</style><style>${readContentStyle()}</style>`;
    document.body.innerHTML = '<main></main>';
    scope = new PluginScope();
  });

  afterEach(async () => {
    turns.splice(0).forEach((turn) => turn.stop());
    await scope.dispose();
    document.head.replaceChildren();
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('keeps a short message whose math is taller than the threshold in full view', async () => {
    const turn = mount(PROMPT);
    expect(turn.clipped()).toBe(false);
    activateUserLatex(scope, gemini, params);

    await vi.waitFor(() =>
      expect(turn.host.querySelectorAll('.gv-user-latex-display')).toHaveLength(2),
    );
    await rescan();
    // Gemini collapses it, but only Voyager's rendering made it tall: nothing is hidden.
    expect(turn.clipped()).toBe(false);
    expect(turn.offersExpand()).toBe(false);
    expect(textWithLatexSource(turn.lines()[0])).toBe(PROMPT[0]);
  });

  it('stays readable with the math rendered after Gemini rebuilds the message', async () => {
    const turn = mount(PROMPT);
    activateUserLatex(scope, gemini, params);
    await vi.waitFor(() =>
      expect(turn.host.querySelectorAll('.gv-user-latex-display')).toHaveLength(2),
    );
    await rescan();

    // A click on the bubble or its expand control rebuilds it from the raw text.
    turn.expandButton()?.click();
    await rescan();
    await vi.waitFor(() =>
      expect(turn.host.querySelectorAll('.gv-user-latex-display')).toHaveLength(2),
    );
    await rescan();

    expect(turn.clipped()).toBe(false);
    expect(turn.offersExpand()).toBe(false);
    expect(turn.lines().map((line) => line.dataset.userLatexOriginal)).toEqual(PROMPT);
  });

  it("leaves Gemini's own expand and collapse alone on a message long without math", async () => {
    const raw = ['one $x$', 'two', 'three', 'four', 'five', 'six'];
    const turn = mount(raw);
    activateUserLatex(scope, gemini, params);
    await vi.waitFor(() => expect(rendered(turn.lines()[0])).toHaveLength(1));
    await rescan();
    expect(turn.clipped()).toBe(true);
    expect(turn.offersExpand()).toBe(true);

    turn.expandButton()!.click();
    await rescan();
    await vi.waitFor(() => expect(rendered(turn.lines()[0])).toHaveLength(1));
    await rescan();
    expect(turn.clipped()).toBe(false);
    expect(turn.expandButton()!.getAttribute('aria-label')).toBe('Collapse');

    turn.expandButton()!.click();
    await rescan();
    expect(turn.clipped()).toBe(true);
  });

  it('gives the message back to Gemini when the plugin turns off', async () => {
    const turn = mount(PROMPT);
    activateUserLatex(scope, gemini, params);
    await vi.waitFor(() =>
      expect(turn.host.querySelectorAll('.gv-user-latex-display')).toHaveLength(2),
    );
    await rescan();

    await scope.dispose();
    expect(turn.lines().map((line) => line.textContent)).toEqual(PROMPT);
    expect(turn.host.attributes).toHaveLength(0);
    expect(turn.clipped()).toBe(false);
  });

  const displays = (turn: GeminiTurn) => turn.host.querySelectorAll('.gv-user-latex-display');
  const LONG = ['one $x$', 'two', 'three', 'four', 'five', 'six'];

  it("outranks Gemini's own scoped rules in every declaration", () => {
    // Gemini's component rules carry its scope attributes (for example
    // `.enable-luminous-fast-follows[_nghost-…] .…luminous-collapsed[_ngcontent-…] { cursor: pointer }`),
    // more specific than any selector here, and jsdom applies no specificity to prove it.
    const css = readFileSync(
      resolve(__dirname, '../../../../styles/contentStyle/025-gemini-user-latex.css'),
      'utf8',
    ).replace(/\/\*[\s\S]*?\*\//g, '');
    const declarations = [...css.matchAll(/\{([^{}]*)\}/g)].flatMap(([, body]) =>
      body
        .split(';')
        .map((declaration) => declaration.trim())
        .filter(Boolean),
    );
    expect(declarations.length).toBeGreaterThan(0);
    expect(declarations.filter((declaration) => !declaration.endsWith('!important'))).toEqual([]);
  });

  it('gives Gemini its collapse back once an edit leaves a long message without math', async () => {
    const turn = mount(['short $x$']);
    activateUserLatex(scope, gemini, params);
    await vi.waitFor(() => expect(turn.host.querySelectorAll('.katex')).toHaveLength(1));
    await rescan();

    turn.edit(['one', 'two', 'three', 'four', 'five', 'six', 'seven']);
    await rescan();

    expect(turn.clipped()).toBe(true);
    expect(turn.offersExpand()).toBe(true);
  });

  it('gives Gemini its collapse back once an edit makes the raw text long', async () => {
    const turn = mount(['short $x$']);
    activateUserLatex(scope, gemini, params);
    await vi.waitFor(() => expect(turn.host.querySelectorAll('.katex')).toHaveLength(1));
    await rescan();

    turn.edit(LONG);
    await rescan();
    await vi.waitFor(() => expect(rendered(turn.lines()[0])).toHaveLength(1));
    await rescan();

    expect(turn.clipped()).toBe(true);
    expect(turn.offersExpand()).toBe(true);
  });

  it('marks nothing on a message whose dollars are only prices', async () => {
    const turn = mount(['costs $5 and $10']);
    activateUserLatex(scope, gemini, params);
    await rescan();

    expect(turn.host.hasAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE)).toBe(false);
  });

  it('keeps a long message clamped when its first scan comes before Gemini measured it', async () => {
    const turn = mount(LONG, { measured: false });
    expect(turn.offersExpand()).toBe(false);
    activateUserLatex(scope, gemini, params);
    turn.measure();
    await vi.waitFor(() => expect(rendered(turn.lines()[0])).toHaveLength(1));
    await rescan();

    expect(turn.clipped()).toBe(true);
    expect(turn.offersExpand()).toBe(true);
  });

  it('marks nothing on a message that is not laid out', async () => {
    const turn = mount(LONG, { measured: false, laidOut: false });
    activateUserLatex(scope, gemini, params);
    await vi.waitFor(() => expect(rendered(turn.lines()[0])).toHaveLength(1));
    await rescan();

    expect(turn.host.hasAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE)).toBe(false);
  });

  it('treats each message on the page by its own text', async () => {
    const short = mount(PROMPT);
    const long = mount(LONG);
    const plain = mount(['hello']);
    activateUserLatex(scope, gemini, params);
    await vi.waitFor(() => expect(displays(short)).toHaveLength(2));
    await vi.waitFor(() => expect(rendered(long.lines()[0])).toHaveLength(1));
    await rescan();

    expect([short, long, plain].map((turn) => turn.clipped())).toEqual([false, true, false]);
    expect([short, long, plain].map((turn) => turn.offersExpand())).toEqual([false, true, false]);
    expect(plain.host.attributes).toHaveLength(0);
  });

  it('clears its mark from a message Gemini detached before the plugin turned off', async () => {
    const turn = mount(PROMPT);
    activateUserLatex(scope, gemini, params);
    await vi.waitFor(() => expect(displays(turn)).toHaveLength(2));
    await rescan();
    expect(turn.host.hasAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE)).toBe(true);

    const main = turn.host.parentElement!;
    turn.host.remove();
    await scope.dispose();
    main.append(turn.host);

    expect(turn.host.hasAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE)).toBe(false);
  });

  it("leaves another activation's mark when one turns off", async () => {
    const turn = mount(PROMPT);
    activateUserLatex(scope, gemini, params);
    await vi.waitFor(() => expect(displays(turn)).toHaveLength(2));
    await rescan();
    const other = new PluginScope();
    activateUserLatex(other, gemini, params);
    await rescan();

    await other.dispose();
    expect(turn.host.hasAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE)).toBe(true);
    expect(turn.clipped()).toBe(false);
  });

  it('reads every message before marking any, and only messages showing raw math', async () => {
    const turns = [mount(PROMPT), mount(['also $y$']), mount(['plain'])];
    const events: string[] = [];
    const computed = window.getComputedStyle.bind(window);
    const setAttribute = Element.prototype.setAttribute;
    const reads = () =>
      vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
        if (element.matches('.query-text')) events.push('read');
        return computed(element, pseudo);
      });
    const read = reads();
    const write = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
      this: Element,
      name: string,
      value: string,
    ) {
      if (name === GEMINI_USER_LATEX_FITS_ATTRIBUTE) events.push('write');
      setAttribute.call(this, name, value);
    });
    activateUserLatex(scope, gemini, params);
    write.mockRestore();
    read.mockRestore();

    expect(events).toEqual(['read', 'read', 'write', 'write']);
    expect(turns.map((turn) => turn.host.hasAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE))).toEqual([
      true,
      true,
      false,
    ]);

    // Once rendered, a later pass (a reply streaming in) measures nothing.
    await vi.waitFor(() => expect(displays(turns[0])).toHaveLength(2));
    await rescan();
    events.length = 0;
    const again = reads();
    document.querySelector('main')!.append(document.createElement('model-response'));
    await rescan();
    again.mockRestore();
    expect(events).toEqual([]);
  });
});

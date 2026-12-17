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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
/** Gemini's own clamp, scoped to its component like the shipped rule. */
const GEMINI_CLAMP =
  '.query-text.collapsed { display: -webkit-box; overflow: hidden; max-height: 96px; }' +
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
  expandButton(): HTMLButtonElement | null;
  /** Whether Gemini's clamp hides part of the message, by the page's computed styles. */
  clipped(): boolean;
  /** Whether a visible control offers to expand the message. */
  offersExpand(): boolean;
  stop(): void;
}

function mountGeminiTurn(raw: readonly string[]): GeminiTurn {
  const host = document.createElement('user-query');
  document.querySelector('main')!.append(host);
  let collapsed = false;
  let expanded = false;
  let overflowing = false;
  let branch: 'plain' | 'expanded' | null = null;
  let resize: MutationObserver | null = null;

  const text = () => host.querySelector<HTMLElement>('.query-text')!;
  /** jsdom has no layout: a line is one row, a display formula three more. */
  const measure = () =>
    Array.from(text().querySelectorAll('p')).reduce(
      (rows, line) => rows + 1 + 3 * line.querySelectorAll('.gv-user-latex-display').length,
      0,
    ) > MAX_LINES;
  const paint = () => {
    const bubble = host.querySelector('.user-query-bubble-with-background')!;
    bubble.classList.toggle('luminous-collapsed', collapsed && overflowing);
    text().classList.toggle('collapsed', collapsed && overflowing);
    host.querySelector('.luminous-toggle-container')?.remove();
    if (!overflowing) return;
    const toggle = document.createElement('div');
    toggle.className = 'luminous-toggle-container';
    toggle.innerHTML = `<button data-test-id="luminous-expand-button" aria-label="${collapsed ? 'Expand' : 'Collapse'}"></button>`;
    toggle.querySelector('button')!.addEventListener('click', () => {
      if (collapsed) {
        expanded = true;
        collapsed = false;
      } else {
        expanded = false;
        collapsed = true;
      }
      render();
    });
    bubble.after(toggle);
  };
  const onMeasure = () => {
    overflowing = measure();
    if (overflowing) {
      if (!expanded) collapsed = true;
    } else {
      collapsed = false;
      expanded = false;
    }
    render();
  };
  function render(): void {
    const next = expanded ? 'expanded' : 'plain';
    if (next !== branch) {
      branch = next;
      resize?.disconnect();
      host.innerHTML =
        `<span class="user-query-bubble-with-background${expanded ? ' luminous-expanded' : ''}">` +
        '<span class="horizontal-container"><div class="query-text gds-body-l">' +
        '<h5 class="cdk-visually-hidden screen-reader-user-query-label">You said</h5>' +
        '</div></span></span>';
      for (const line of raw) {
        const p = document.createElement('p');
        p.className = 'query-text-line';
        p.textContent = line;
        text().append(p);
      }
      // Measured right after the new view renders, before any other script runs.
      paint();
      onMeasure();
      // A ResizeObserver on the text; jsdom stands it in with content changes.
      resize = new MutationObserver(onMeasure);
      resize.observe(text(), {
        childList: true,
        subtree: true,
        characterData: true,
      });
      return;
    }
    paint();
  }
  render();

  return {
    host,
    text,
    lines: () => Array.from(host.querySelectorAll<HTMLElement>('p.query-text-line')),
    expandButton: () =>
      host.querySelector<HTMLButtonElement>('[data-test-id="luminous-expand-button"]'),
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
  const mount = (raw: readonly string[]) => {
    const turn = mountGeminiTurn(raw);
    turns.push(turn);
    return turn;
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    _resetUserLatexKatexLoader();
    renderToString.mockClear();
    document.head.innerHTML = `<style>${GEMINI_CLAMP}</style><style>${readContentStyle()}</style>`;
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
});

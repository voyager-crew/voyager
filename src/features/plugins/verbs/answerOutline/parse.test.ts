import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseAnswerOutline } from './parse';

const bodyContent =
  '<h2>Question 1: Algebra</h2><h3>Context</h3><p><strong>第二题：几何</strong></p>';

describe('parseAnswerOutline', () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('reads structured short replies and ignores steps, lists, code and thoughts', () => {
    document.body.innerHTML =
      '<message-content>' +
      bodyContent +
      '<h3>Step 1: solve</h3><ol><li><p>Collect terms</p></li><li><p>Check</p></li></ol>' +
      '<pre>Question 3</pre><model-thoughts><h2>Hidden plan</h2></model-thoughts>' +
      '<blockquote><h2>Quoted</h2></blockquote></message-content>';
    expect(
      parseAnswerOutline(document.querySelector('message-content') as HTMLElement).map(
        ({ title }) => title,
      ),
    ).toEqual(['Question 1: Algebra', 'Context', '第二题：几何']);
  });

  it('requires independent prose for adjacent plain numbered sections', () => {
    document.body.innerHTML =
      '<message-content><p><b>1. Inputs</b></p><p>First description.</p>' +
      '<p><b>2. Outputs</b></p><p>Second description.</p><p>3. a plain list item</p></message-content>';
    expect(
      parseAnswerOutline(document.querySelector('message-content') as HTMLElement).map(
        ({ title }) => title,
      ),
    ).toEqual(['1. Inputs', '2. Outputs']);
  });

  it('ignores Q-prefixed prose, table cells and years as question numbers', () => {
    document.body.innerHTML =
      '<message-content><h2>Overview</h2>' +
      '<p>Q3 revenue grew 20% and stayed flat for a while.</p>' +
      '<p>Problem 2 is that the cache is stale.</p>' +
      '<p>Q4: revenue grew 20% because the new pricing landed in every region at once, across all plans.</p>' +
      '<table><tr><th>Q1 2026</th><td><p>Q2: 4%</p></td></tr></table>' +
      '<p>2025. Review</p><p>The year in short.</p><p>2026. Plan</p><p>What comes next.</p>' +
      '<p><b>1. Inputs</b></p><p>First description.</p>' +
      '<p><b>2. Outputs</b></p><p>Second description.</p></message-content>';
    expect(
      parseAnswerOutline(document.querySelector('message-content') as HTMLElement).map(
        ({ title }) => title,
      ),
    ).toEqual(['Overview', '1. Inputs', '2. Outputs']);
  });

  it('keeps short question paragraphs in Chinese, numbered and bold forms', () => {
    document.body.innerHTML =
      '<message-content><p>第 1 题</p><p>Algebra.</p><p>Q2: Geometry</p><p>Shapes.</p>' +
      '<p><b>Question 3.</b> Limits</p><p>Calculus.</p></message-content>';
    expect(
      parseAnswerOutline(document.querySelector('message-content') as HTMLElement).map(
        ({ title }) => title,
      ),
    ).toEqual(['第 1 题', 'Q2: Geometry', 'Question 3. Limits']);
  });

  const titles = (html: string) => {
    document.body.innerHTML = `<message-content>${html}</message-content>`;
    return parseAnswerOutline(document.querySelector('message-content') as HTMLElement).map(
      ({ title }) => title,
    );
  };

  it('reads numbered sections that hold several paragraphs, code and lists', () => {
    const long = 'We start from the definition and expand every term before we simplify it again';
    expect(
      titles(
        '<p><strong>1. 求导</strong></p><p>首先写出定义。</p><pre><code>f(x) = x^2</code></pre>' +
          '<ul><li>链式法则</li><li>乘积法则</li></ul><p>所以结果是 2x。</p>' +
          '<p><strong>2. 积分</strong></p><p>换元。</p><p>再分部积分。</p>' +
          `<p><strong>3. Limits:</strong> ${long}, step by step.</p><p>Then take the limit.</p>`,
      ),
    ).toEqual(['1. 求导', '2. 积分', '3. Limits']);
  });

  it('reads Japanese and Traditional Chinese question labels', () => {
    expect(
      titles(
        '<h3>第1問</h3><p>a</p><h3>問2</h3><p>b</p><h3>問題3</h3><p>c</p>' +
          '<p>第4題</p><p>d</p><p>題目5</p><p>e</p>',
      ),
    ).toEqual(['第1問', '問2', '問題3', '第4題', '題目5']);
  });

  it('lists one-paragraph parts by their bold lead (Gemini format a)', () => {
    const parts = [
      ['1. Linear equation:', 'Solve 2x+3=7. Subtract 3 and halve, so x = 2.'],
      ['2. Quadratic:', 'Solve x^2-4=0. Factor it, so x = 2 or x = -2.'],
      ['3. Fractions:', 'Add 1/2 and 1/3. The common denominator gives 5/6.'],
    ];
    expect(
      titles(
        '<p>Here are the solutions.</p>' +
          parts.map(([lead, body]) => `<p><strong>${lead}</strong> ${body}</p>`).join(''),
      ),
    ).toEqual(parts.map(([lead]) => lead.replace(/:$/, '')));
  });

  it('lists Chinese and bare-number bold leads with the first sentence', () => {
    const long = '已知函数在区间上连续，请证明存在一点使导数为零。再给出构造。';
    expect(
      titles(
        `<p><strong>第 1 题：</strong>解方程 2x+3=7。移项得 x=2。</p>` +
          `<p><strong>第二题：</strong>${long}</p>` +
          '<p><b>1.</b> Revenue grew 12%. It beat the plan.</p>' +
          '<p><b>2.</b> Costs fell 3%. Margins rose.</p>',
      ),
    ).toEqual([
      '第 1 题：解方程 2x+3=7。',
      '第二题：已知函数在区间上连续，请证明存在一点使导数为零。',
      '1. Revenue grew 12%.',
      '2. Costs fell 3%.',
    ]);
  });

  it('lists a main ordered list of substantial items (Gemini format b)', () => {
    const items = [
      'Solve 2x+3=7: subtract 3 from both sides and halve, so x = 2.',
      '<strong>Quadratic:</strong> factor x^2-4 as (x-2)(x+2), so x = 2 or x = -2.',
      'Add 1/2 and 1/3 over the common denominator 6 to get 5/6.',
    ];
    expect(titles(`<ol>${items.map((item) => `<li><p>${item}</p></li>`).join('')}</ol>`)).toEqual([
      '1. Solve 2x+3=7',
      '2. Quadratic',
      '3. Add 1/2 and 1/3 over the common…',
    ]);
    expect(
      titles(`<ol start="4">${items.map((item) => `<li>${item}</li>`).join('')}</ol>`),
    ).toEqual(['4. Solve 2x+3=7', '5. Quadratic', '6. Add 1/2 and 1/3 over the common…']);
  });

  it('leaves short bullet lists and lone or comma bold leads out', () => {
    expect(
      titles(
        '<h2>Plan</h2><p>Buy:</p><ol><li>Milk</li><li>Eggs</li><li>Bread</li></ol>' +
          '<ol><li>A long enough first item for the list rule.</li><li>Too short.</li>' +
          '<li>Another long enough item for the list rule.</li></ol>' +
          '<h2>Notes</h2><p><b>Q1:</b> Revenue grew 12% across every region we sell in.</p>' +
          '<p><b>1. First,</b> check the cache.</p><p><b>2. Then,</b> retry it.</p>',
      ),
    ).toEqual(['Plan', 'Notes']);
  });

  it('leaves out digit-ending prose and bold leads that start a sentence', () => {
    expect(
      titles(
        '<h2>Results</h2><p>1. Revenue grew to $100.</p><p>Detail.</p>' +
          '<p>2. Costs fell to 2025.</p><p>Detail.</p><p>Q4: revenue hit 2025.</p>' +
          '<h2>Notes</h2><p><b>Q1:</b> Revenue grew 12% across every region we sell in, led by new plans.</p>' +
          '<p><b>1. First,</b> check the cache before you trust any number that comes back from it.</p>' +
          '<p>Detail.</p><p><b>2. Then,</b> retry the request after the cache has been cleared out.</p>' +
          '<p>Detail.</p>',
      ),
    ).toEqual(['Results', 'Notes']);
  });

  it('keeps numbered sections around a structured list inside them', () => {
    const list =
      '<ol><li><p><b>Setup</b></p><p>Install.</p></li><li><p><b>Run</b></p><p>Start.</p></li></ol>';
    expect(
      titles(`<p><b>1. Prepare</b></p><p>Steps:</p>${list}<p><b>2. Ship</b></p><p>Deploy.</p>`),
    ).toEqual(['1. Prepare', '2. Ship']);
    expect(titles(`<p><b>1. Prepare</b></p><p>Steps:</p>${list}`)).toEqual(['Setup', 'Run']);
  });

  it('keeps the TeX source of inline formulas in titles', () => {
    expect(
      titles(
        '<h2><span class="math-inline" data-math="x^2+1=0"><span class="katex">' +
          '<span class="katex-html" aria-hidden="true">x2+1=0</span></span></span></h2>' +
          '<h2>Solve <span class="katex"><span class="katex-mathml"><math><semantics>' +
          '<annotation encoding="application/x-tex">\\frac{1}{2}</annotation></semantics></math></span>' +
          '<span class="katex-html" aria-hidden="true">1/2</span></span></h2>',
      ),
    ).toEqual(['x^2+1=0', 'Solve \\frac{1}{2}']);
  });

  it('reads structured ordered lists without needing :has() in Firefox ESR 115', () => {
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
      if (selector.includes(':has(')) throw new DOMException('Unsupported selector', 'SyntaxError');
      return matches.call(this, selector);
    });
    document.body.innerHTML =
      '<message-content><ol><li><p><b>Inputs</b></p><p>First description.</p></li>' +
      '<li><p><strong>Outputs</strong></p><p>Second description.</p></li></ol></message-content>';
    expect(
      parseAnswerOutline(document.querySelector('message-content') as HTMLElement).map(
        ({ title }) => title,
      ),
    ).toEqual(['Inputs', 'Outputs']);
  });

  it('reads each plain paragraph without cloning it', () => {
    document.body.innerHTML =
      '<message-content><p><b>1. Inputs</b></p><p>First.</p><p><b>2. Outputs</b></p><p>Second.</p></message-content>';
    const clone = vi.spyOn(Node.prototype, 'cloneNode');
    expect(
      parseAnswerOutline(document.querySelector('message-content') as HTMLElement),
    ).toHaveLength(2);
    expect(clone).not.toHaveBeenCalled();
  });
});

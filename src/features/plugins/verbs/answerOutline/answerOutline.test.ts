import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginScope } from '../../runtime/pluginScope';
import { answerOutlinePrimitive } from './index';
import { parseAnswerOutline } from './parse';

const bodyContent =
  '<h2>Question 1: Algebra</h2><h3>Context</h3><p><strong>第二题：几何</strong></p>';

function activate(
  scope: PluginScope,
  params: Record<string, string> = { content: 'message-content', actions: 'message-actions' },
) {
  answerOutlinePrimitive.activate(scope, params, {
    doc: document,
    pluginId: 'test',
    settings: {},
    setTargetCounter: vi.fn(),
    adapter: {
      id: 'test',
      label: 'test',
      matches: [],
      selectors: { assistantTurn: 'model-response' },
      capabilities: new Set(),
      theme: { hostSelector: 'html', lightSelector: '.light', darkSelector: '.dark' },
    },
  });
}

describe('answerOutline', () => {
  let scope: PluginScope;
  beforeEach(() => {
    scope = new PluginScope();
  });

  afterEach(async () => {
    await scope.dispose();
    document.body.replaceChildren();
    vi.useRealTimers();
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

  it('mounts before the actions, ignores a stale target and cleans up', async () => {
    document.body.innerHTML =
      '<main><model-response><message-content>' +
      bodyContent +
      '</message-content><message-actions></message-actions></model-response></main>';
    activate(scope);
    const outline = document.querySelector('.gv-answer-outline')!;
    expect(outline.nextElementSibling?.tagName).toBe('MESSAGE-ACTIONS');
    expect(outline.querySelector('ul')?.hidden).toBe(true);
    expect(outline.querySelector('ul')?.hasAttribute('inert')).toBe(true);
    outline.querySelector('button')!.click();
    expect(outline.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
    expect(outline.querySelector('ul')?.hasAttribute('inert')).toBe(false);
    const target = document.querySelector('h2')!;
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    const first = outline.querySelector('li button') as HTMLButtonElement;
    first.click();
    expect(scroll).toHaveBeenCalledOnce();
    expect(target.hasAttribute('data-gv-answer-outline-target')).toBe(true);
    const replacement = document.createElement('h2');
    replacement.textContent = 'Question 1: Arithmetic';
    target.replaceWith(replacement);
    first.click();
    expect(scroll).toHaveBeenCalledOnce();
    const replacementScroll = vi.fn();
    replacement.scrollIntoView = replacementScroll;
    await vi.waitFor(() => {
      expect(outline.querySelector('li button')?.textContent).toBe('Question 1: Arithmetic');
    });
    expect(outline.querySelector('ul')?.hidden).toBe(false);
    (outline.querySelector('li button') as HTMLButtonElement).click();
    expect(replacementScroll).toHaveBeenCalledOnce();
    await scope.dispose();
    expect(document.querySelector('.gv-answer-outline')).toBeNull();
    expect(target.hasAttribute('data-gv-answer-outline-target')).toBe(false);
    expect(replacement.hasAttribute('data-gv-answer-outline-target')).toBe(false);
  });

  it('keeps identical headings scoped to their own complete answer through a remount', async () => {
    document.body.innerHTML = `
      <model-response><message-content><h2>第 1 题</h2><p>Algebra</p><h2>第 2 题</h2></message-content><message-actions></message-actions></model-response>
      <model-response><message-content><h2>第 1 题</h2><p>Geometry</p></message-content></model-response>
    `;
    activate(scope);
    const [first, second] = document.querySelectorAll('model-response');
    const firstOutline = first.querySelector('.gv-answer-outline')!;
    firstOutline.querySelector('button')!.click();
    expect(second.querySelector('.gv-answer-outline')).toBeNull();

    const secondBody = second.querySelector('message-content')!;
    secondBody.insertAdjacentHTML('beforeend', '<h2>第 2 题</h2>');
    second.append(document.createElement('message-actions'));
    await vi.waitFor(() => expect(second.querySelector('.gv-answer-outline')).not.toBeNull());
    const secondOutline = second.querySelector('.gv-answer-outline')!;
    for (const root of [firstOutline, secondOutline]) {
      const controls = root.querySelector('button')!.getAttribute('aria-controls');
      expect(document.getElementById(controls!)).toBe(root.querySelector('ul'));
    }
    expect(secondOutline.querySelector('ul')?.hidden).toBe(true);
    secondOutline.querySelector('button')!.click();
    firstOutline.querySelector('button')!.click();
    expect(firstOutline.querySelector('ul')?.hidden).toBe(true);
    expect(secondOutline.querySelector('ul')?.hidden).toBe(false);

    const firstScroll = vi.fn();
    const secondScroll = vi.fn();
    first.querySelector('h2')!.scrollIntoView = firstScroll;
    second.querySelector('h2')!.scrollIntoView = secondScroll;
    const staleEntry = secondOutline.querySelector<HTMLButtonElement>('li button')!;
    staleEntry.click();
    expect(secondScroll).toHaveBeenCalledOnce();
    expect(firstScroll).not.toHaveBeenCalled();

    secondBody.replaceWith(secondBody.cloneNode(true));
    staleEntry.click();
    expect(secondScroll).toHaveBeenCalledOnce();
    await vi.waitFor(() => {
      expect(secondOutline.isConnected).toBe(false);
      expect(second.querySelector('.gv-answer-outline ul[hidden]')).not.toBeNull();
    });
    expect(firstOutline.isConnected).toBe(true);
    await scope.dispose();
    expect(document.querySelector('.gv-answer-outline')).toBeNull();
  });

  const outline = '.gv-answer-outline';
  const mark = 'data-gv-answer-outline-target';
  const questions = '<h2>第 1 题</h2><h2>第 2 题</h2>';

  async function flush() {
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(100);
  }

  it('keeps only the visible branch when switching back to an earlier sibling', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <model-response>
        <message-content hidden>${questions}</message-content>
        <message-content>${questions}</message-content>
        <message-actions></message-actions>
      </model-response>`;
    activate(scope);
    const [previous, current] = document.querySelectorAll<HTMLElement>('message-content');
    document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
    const old = document.querySelector<HTMLButtonElement>('li button')!;
    const previousScroll = vi.fn();
    const currentScroll = vi.fn();
    previous.querySelector('h2')!.scrollIntoView = previousScroll;
    current.querySelector('h2')!.scrollIntoView = currentScroll;
    previous.hidden = false;
    current.hidden = true;
    await flush();
    expect(document.querySelectorAll(outline)).toHaveLength(1);
    old.click();
    expect(currentScroll).not.toHaveBeenCalled();
    expect(previousScroll).not.toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
    document.querySelector<HTMLButtonElement>('li button')!.click();
    expect(previousScroll).toHaveBeenCalledOnce();
  });

  it('invalidates controls and highlighting when regeneration reuses the same nodes', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<model-response data-message-id="a">
      <message-content>${questions}<p>Algebra</p></message-content>
      <message-actions></message-actions></model-response>`;
    activate(scope, {
      content: 'message-content',
      actions: 'message-actions',
      versionAttribute: 'data-message-id',
    });
    const target = document.querySelector('h2')!;
    target.scrollIntoView = vi.fn();
    document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
    const old = document.querySelector<HTMLButtonElement>('li button')!;
    old.click();
    expect(target.hasAttribute(mark)).toBe(true);
    document.querySelector('model-response')!.setAttribute('data-message-id', 'b');
    document.querySelector('p')!.textContent = 'Geometry';
    await flush();
    old.click();
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(target.hasAttribute(mark)).toBe(false);
    document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
    document.querySelector<HTMLButtonElement>('li button')!.click();
    expect(target.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('coalesces streaming edits and cancels pending work on disable', async () => {
    vi.useFakeTimers();
    const timers = vi.getTimerCount();
    const styles = document.head.querySelectorAll('style').length;
    document.body.innerHTML = `<model-response><message-content><h2>第 1 题</h2></message-content>
      <message-actions></message-actions></model-response>`;
    activate(scope);
    const body = document.querySelector('message-content')!;
    await flush();
    expect(document.querySelector(outline)).toBeNull();
    body.insertAdjacentHTML('beforeend', '<h2>第</h2>');
    const text = body.lastElementChild!.firstChild!;
    text.textContent += ' 2';
    text.textContent += ' 题';
    await flush();
    expect(document.querySelectorAll(outline)).toHaveLength(1);
    expect([...document.querySelectorAll('li button')].map((el) => el.textContent)).toEqual([
      '第 1 题',
      '第 2 题',
    ]);
    const target = document.querySelector('h2')!;
    target.scrollIntoView = vi.fn();
    document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
    const stale = document.querySelector<HTMLButtonElement>('li button')!;
    stale.click();
    body.insertAdjacentHTML('beforeend', '<h2>第 3 题</h2>');
    await Promise.resolve();
    await scope.dispose();
    stale.click();
    body.insertAdjacentHTML('beforeend', '<h2>第 4 题</h2>');
    await flush();
    expect(document.querySelector(outline)).toBeNull();
    expect(target.hasAttribute(mark)).toBe(false);
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(document.head.querySelectorAll('style')).toHaveLength(styles);
    expect(vi.getTimerCount()).toBe(timers);
  });

  it('rejects a click before the route poll and rebuilds from the new account only', async () => {
    vi.useFakeTimers();
    const original = location.href;
    const turn = `<model-response><message-content>${questions}</message-content>
      <message-actions></message-actions></model-response>`;
    try {
      history.replaceState(null, '', '/u/0/app/abc');
      document.body.innerHTML = turn;
      activate(scope);
      const old = document.querySelector('h2')!;
      old.scrollIntoView = vi.fn();
      document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
      const stale = document.querySelector<HTMLButtonElement>('li button')!;
      history.replaceState(null, '', '/u/1/app/abc');
      stale.click();
      expect(old.scrollIntoView).not.toHaveBeenCalled();
      expect(document.querySelector(outline)).toBeNull();
      document.body.innerHTML = turn;
      await flush();
      const next = document.querySelector('h2')!;
      next.scrollIntoView = vi.fn();
      stale.click();
      expect(next.scrollIntoView).not.toHaveBeenCalled();
      document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
      document.querySelector<HTMLButtonElement>('li button')!.click();
      expect(next.scrollIntoView).toHaveBeenCalledOnce();
    } finally {
      history.replaceState(null, '', original);
    }
  });

  it('follows streaming inside the nested Gemini markdown panel', async () => {
    vi.useFakeTimers();
    const plugin = await import('../../catalog/sites/gemini/plugins/answer-outline/plugin.json');
    const params = plugin.default.contributes.domOps[0].params as Record<string, string>;
    document.body.innerHTML = `<model-response><message-content>
      <div class="markdown markdown-main-panel"><h2>第 1 题</h2><p>Algebra</p></div>
      </message-content><message-actions></message-actions></model-response>`;
    activate(scope, params);
    const panel = document.querySelector('.markdown')!;
    await flush();
    expect(document.querySelector(outline)).toBeNull();
    panel.insertAdjacentHTML('beforeend', '<h2>第 2 题</h2>');
    await flush();
    expect(document.querySelectorAll('li button')).toHaveLength(2);
    panel.insertAdjacentHTML('beforeend', '<h2>第</h2>');
    panel.lastElementChild!.firstChild!.textContent += ' 3 题';
    await flush();
    expect(document.querySelectorAll(outline)).toHaveLength(1);
    expect([...document.querySelectorAll('li button')].map((el) => el.textContent)).toEqual([
      '第 1 题',
      '第 2 题',
      '第 3 题',
    ]);
  });

  it('skips the pass when only unrelated page attributes change', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<aside></aside><model-response><message-content>${questions}
      </message-content><message-actions></message-actions></model-response>`;
    activate(scope);
    expect(document.querySelector(outline)).not.toBeNull();
    const timers = vi.getTimerCount();
    document.querySelector('aside')!.className = 'open';
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(timers);
    document.querySelector('message-content')!.insertAdjacentHTML('beforeend', '<h2>第 3 题</h2>');
    await flush();
    expect(document.querySelectorAll('li button')).toHaveLength(3);
  });

  it('accepts only an attribute name for versionAttribute', () => {
    expect(answerOutlinePrimitive.validateParams({ versionAttribute: 'data-message-id' })).toEqual({
      success: true,
      data: { versionAttribute: 'data-message-id' },
    });
    expect(answerOutlinePrimitive.validateParams({ versionAttribute: '[data-x]' }).success).toBe(
      false,
    );
  });

  it('keeps a new chat that streams before it gains its conversation id', async () => {
    vi.useFakeTimers();
    const original = location.href;
    try {
      history.replaceState(null, '', '/app');
      document.body.innerHTML = `<model-response><message-content><h2>第 1 题</h2></message-content>
        <message-actions></message-actions></model-response>`;
      activate(scope);
      history.replaceState(null, '', '/app/abc');
      await vi.advanceTimersByTimeAsync(500);
      document
        .querySelector('message-content')!
        .insertAdjacentHTML('beforeend', '<h2>第 2 题</h2>');
      await flush();
      expect(document.querySelectorAll('li button')).toHaveLength(2);
    } finally {
      history.replaceState(null, '', original);
    }
  });

  it('treats an account control that appears late as the same account', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<model-response><message-content>${questions}</message-content>
      <message-actions></message-actions></model-response>`;
    activate(scope);
    const header = document.createElement('header');
    header.setAttribute('data-email', 'person@example.com');
    document.body.prepend(header);
    await flush();
    const target = document.querySelector('h2')!;
    target.scrollIntoView = vi.fn();
    document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
    document.querySelector<HTMLButtonElement>('li button')!.click();
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(document.querySelector(outline)).not.toBeNull();
    header.setAttribute('data-email', 'other@example.com');
    document.querySelector<HTMLButtonElement>('li button')!.click();
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(document.querySelector(outline)).toBeNull();
  });

  it('jumps while the answer is still streaming', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<model-response><message-content>${questions}</message-content>
      <message-actions></message-actions></model-response>`;
    activate(scope);
    const target = document.querySelector('h2')!;
    target.scrollIntoView = vi.fn();
    document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
    document.querySelector('message-content')!.insertAdjacentHTML('beforeend', '<p>More</p>');
    document.querySelector<HTMLButtonElement>('li button')!.click();
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
  });
});

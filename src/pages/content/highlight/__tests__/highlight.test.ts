import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { HighlightRecordV1 } from '@/core/types/highlight';
import { isHighlightColor, normalizeHighlightColorPalette } from '@/core/types/highlight';

import { historyTimestampStore } from '../../timestamp/historyTimestamps';
import { HighlightMarks } from '../HighlightMarks';
import { buildHighlightAnchor, resolveHighlightAnchor } from '../anchor';
import { collectHighlightTurns, findHighlightTurn, getHighlightSelectionContext } from '../dom';
import { installConversation, makeRecord, selectText } from './fixtures';

describe('highlight anchors', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('accepts six-digit custom colors and rejects malformed values', () => {
    expect(isHighlightColor('#12Abef')).toBe(true);
    expect(isHighlightColor('#abc')).toBe(false);
    expect(isHighlightColor('red')).toBe(false);
  });

  it('keeps exactly five palette slots and migrates a legacy custom default', () => {
    expect(normalizeHighlightColorPalette(undefined, '#123456')).toEqual([
      '#123456',
      'green',
      'blue',
      'pink',
      '#c084fc',
    ]);
    expect(normalizeHighlightColorPalette(['#111111', '#222222'])).toEqual([
      '#111111',
      '#222222',
      'blue',
      'pink',
      '#c084fc',
    ]);
    expect(
      normalizeHighlightColorPalette([
        '#111111',
        '#222222',
        '#333333',
        '#444444',
        '#555555',
        '#666666',
      ]),
    ).toHaveLength(5);
  });

  it('builds a position and quote anchor from the model response', () => {
    const root = document.createElement('div');
    root.textContent = 'Prefix selected text suffix';
    document.body.appendChild(root);

    const anchor = buildHighlightAnchor(root, selectText(root, 'selected text'));

    expect(anchor).toMatchObject({
      quote: { exact: 'selected text', prefix: 'Prefix ', suffix: ' suffix' },
      position: { start: 7, end: 20 },
    });
    expect(anchor?.sourceTextHash).toBeTruthy();
  });

  it('falls back to quote context after the response moves', () => {
    const original = document.createElement('div');
    original.textContent = 'Before target after';
    document.body.appendChild(original);
    const anchor = buildHighlightAnchor(original, selectText(original, 'target'));
    if (!anchor) throw new Error('Expected anchor');

    const changed = document.createElement('div');
    changed.textContent = 'Inserted. Before target after';
    document.body.appendChild(changed);
    const resolved = resolveHighlightAnchor(changed, anchor);

    expect(resolved?.toString()).toBe('target');
  });

  it('does not resolve an ambiguous quote without distinguishing context', () => {
    const root = document.createElement('div');
    root.textContent = 'same same';
    document.body.appendChild(root);
    const anchor: HighlightRecordV1['anchor'] = {
      quote: { exact: 'same', prefix: '', suffix: '' },
      position: { start: 20, end: 24 },
      sourceTextHash: 'old',
    };

    expect(resolveHighlightAnchor(root, anchor)).toBeNull();
  });

  it('does not trust the old position when the response hash and context changed', () => {
    const root = document.createElement('div');
    root.textContent = 'New xx target yy';
    document.body.appendChild(root);
    const anchor: HighlightRecordV1['anchor'] = {
      quote: { exact: 'target', prefix: 'Old xx ', suffix: ' old suffix' },
      position: { start: 7, end: 13 },
      sourceTextHash: 'old-response-hash',
    };

    expect(resolveHighlightAnchor(root, anchor)).toBeNull();
  });
});

describe('highlight conversation DOM', () => {
  it('keeps priority and document order within a folded reply, excluding thought roots', () => {
    const response = installConversation();
    const host = response.parentElement!;
    host.hidden = true;
    host.insertAdjacentHTML(
      'afterbegin',
      `
      <div class="markdown" id="first-markdown"></div>
      <model-thoughts><message-content id="reasoning"></message-content></model-thoughts>
      <div class="markdown markdown-main-panel" id="panel"></div>
      <div class="markdown" id="second-markdown"></div>
    `,
    );
    const [turn] = collectHighlightTurns();
    expect(turn.assistantRoot).toBe(response);
    expect(turn.assistantRoots.map((root) => root.id)).toEqual([
      'response',
      'panel',
      'first-markdown',
      'second-markdown',
    ]);
  });

  it('does not rescan a mounted mark until its host is replaced', () => {
    history.replaceState({}, '', '/app/test');
    const response = installConversation();
    const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const record = makeRecord(anchor);
    const records = new Map([[record.id, record]]);
    const marks = new HighlightMarks();
    marks.render(records);
    expect(response.querySelector('mark')?.textContent).toBe('target');
    const scans = vi.spyOn(response.parentElement!, 'querySelectorAll');
    marks.render(records);
    expect(scans).not.toHaveBeenCalled();
    scans.mockRestore();
    const replacement = installConversation();
    marks.render(records);
    expect(replacement.querySelector('mark')?.textContent).toBe('target');
    expect(response.querySelector('mark')).toBeNull();
    marks.clear();
  });

  it.each(['yellow', '#12abef'] as const)(
    'writes nothing to a %s mark that is already correct',
    (color) => {
      history.replaceState({}, '', '/app/test');
      const response = installConversation();
      const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
      if (!anchor) throw new Error('Expected anchor');
      const record = { ...makeRecord(anchor), color, note: 'A note' };
      const records = new Map([[record.id, record]]);
      const marks = new HighlightMarks();
      marks.render(records);
      const observer = new MutationObserver(() => undefined);
      observer.observe(document.body, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true,
      });

      marks.render(records);
      expect(observer.takeRecords()).toEqual([]);

      const mark = response.querySelector('mark')!;
      marks.update({ ...record, color: 'green', note: '' });
      expect(mark.className).toBe('gv-highlight-mark gv-highlight-mark-green');
      expect(mark.style.backgroundColor).toBe('');
      expect(mark.hasAttribute('title')).toBe(false);
      observer.disconnect();
      marks.clear();
    },
  );

  it('excludes Deep Research immersive nodes from turn pairing', () => {
    document.body.innerHTML = `
      <main>
        <div class="user-query-bubble-with-background">Real question</div>
        <model-response><message-content id="real-response">Real answer</message-content></model-response>
        <deep-research-immersive-panel>
          <div class="user-query-bubble-with-background">Report prompt</div>
          <model-response><message-content id="report-response">Report body</message-content></model-response>
        </deep-research-immersive-panel>
      </main>
    `;
    const report = document.getElementById('report-response');
    if (!(report instanceof HTMLElement)) throw new Error('Expected report response');

    expect(collectHighlightTurns()).toHaveLength(1);
    expect(getHighlightSelectionContext(selectText(report, 'Report body'))).toBeNull();
  });

  it('resolves a legacy highlight through the complete identity map', () => {
    history.replaceState({}, '', '/app/test');
    installConversation();
    const resolve = vi
      .spyOn(historyTimestampStore, 'resolveCanonicalTurnId')
      .mockImplementation((_conversationId, turnId) =>
        turnId === 'u-0' || turnId === 's-1111111111111111' ? 's-1111111111111111' : null,
      );

    expect(findHighlightTurn('u-0')?.turnId).toBe('s-1111111111111111');

    resolve.mockRestore();
  });

  it('does not create a highlight from a mounted positional fallback', () => {
    history.replaceState({}, '', '/app/test');
    const response = installConversation();
    document.querySelector('.conversation-container')?.removeAttribute('id');
    const resolve = vi
      .spyOn(historyTimestampStore, 'resolveCanonicalTurnId')
      .mockReturnValue('s-1111111111111111');

    expect(getHighlightSelectionContext(selectText(response, 'target'))).toBeNull();
    expect(resolve).not.toHaveBeenCalled();

    resolve.mockRestore();
  });
});

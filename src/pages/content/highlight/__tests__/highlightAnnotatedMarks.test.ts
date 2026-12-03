import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  HighlightAccountScope,
  HighlightRecordV1,
  HighlightUpdatePatch,
} from '@/core/types/highlight';

import { HIGHLIGHT_ANNOTATED_CLASS, HighlightMarks } from '../HighlightMarks';
import { buildHighlightAnchor } from '../anchor';
import { HighlightClient } from '../client';
import { HighlightManager } from '../manager';
import { installConversation, makeRecord, selectText } from './fixtures';

vi.mock('@/core/services/AccountIsolationService', () => ({
  detectAccountContextFromDocument: vi.fn(() => ({ routeUserId: '0', email: null })),
  accountIsolationService: {
    resolveAccountScope: vi.fn(async () => ({
      accountKey: 'route:0',
      accountId: 1,
      routeUserId: '0',
      emailHash: null,
    })),
  },
}));

const marks = () => Array.from(document.querySelectorAll<HTMLElement>('.gv-highlight-mark'));

function targetRecord(overrides: Partial<HighlightRecordV1> = {}): HighlightRecordV1 {
  const response = installConversation();
  const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
  if (!anchor) throw new Error('Expected anchor');
  return makeRecord(anchor, overrides);
}

describe('annotated highlight marks', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('marks a restored highlight with a note and leaves blank notes plain', () => {
    const view = new HighlightMarks();
    view.render(new Map([['highlight-1', targetRecord({ note: '  why this matters  ' })]]));

    const [mark] = marks();
    expect(mark.classList).toContain('gv-highlight-mark');
    expect(mark.classList).toContain(HIGHLIGHT_ANNOTATED_CLASS);
    expect(mark.title).toBe('why this matters');
    expect(mark.style.getPropertyValue('--gv-highlight-color')).toBe('#facc15');

    view.clear();
    view.render(new Map([['highlight-1', targetRecord({ note: ' \n ' })]]));
    expect(marks()[0].classList).not.toContain(HIGHLIGHT_ANNOTATED_CLASS);
    expect(marks()[0].hasAttribute('title')).toBe(false);
  });

  it('marks every mark of a highlight that spans several text nodes', () => {
    const response = installConversation();
    response.innerHTML = 'Alpha <strong>tar</strong>get Omega';
    const bold = response.querySelector('strong')!.firstChild as Text;
    const after = response.querySelector('strong')!.nextSibling as Text;
    const range = document.createRange();
    range.setStart(bold, 0);
    range.setEnd(after, 3);
    const anchor = buildHighlightAnchor(response, range);
    if (!anchor) throw new Error('Expected anchor');
    const record = makeRecord(anchor, { note: 'two nodes', color: '#123456' });
    const view = new HighlightMarks();

    view.render(new Map([[record.id, record]]));
    expect(marks().map((mark) => mark.textContent)).toEqual(['tar', 'get']);
    expect(marks().every((mark) => mark.classList.contains(HIGHLIGHT_ANNOTATED_CLASS))).toBe(true);

    view.update({ ...record, note: undefined });
    expect(marks()).toHaveLength(2);
    expect(marks().some((mark) => mark.classList.contains(HIGHLIGHT_ANNOTATED_CLASS))).toBe(false);

    // A synced edit re-renders the same marks in place.
    view.render(new Map([[record.id, { ...record, note: 'back again' }]]));
    expect(marks().every((mark) => mark.classList.contains(HIGHLIGHT_ANNOTATED_CLASS))).toBe(true);
    expect(marks().every((mark) => mark.title === 'back again')).toBe(true);
  });
});

class NoteClient extends HighlightClient {
  constructor(private listed: HighlightRecordV1[]) {
    super();
  }

  override async list(): Promise<HighlightRecordV1[]> {
    return this.listed;
  }

  override async update(
    _scope: HighlightAccountScope,
    _conversationId: string,
    id: string,
    patch: HighlightUpdatePatch,
  ): Promise<HighlightRecordV1> {
    const current = this.listed.find((record) => record.id === id)!;
    const updated = { ...current, color: patch.color ?? current.color, note: patch.note ?? '' };
    this.listed = [updated];
    return updated;
  }
}

describe('annotated highlight marks through the editor', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.getElementById('gv-highlight-style')?.remove();
  });

  async function saveNote(text: string): Promise<void> {
    marks()[0].click();
    document.querySelector<HTMLTextAreaElement>('.gv-highlight-note')!.value = text;
    document.querySelector<HTMLButtonElement>('.gv-highlight-popover-button-primary')!.click();
    await vi.waitFor(() => expect(document.querySelector('.gv-highlight-popover')).toBeNull());
  }

  it('adds the class when a note is saved and drops it when the note is cleared', async () => {
    window.history.replaceState(null, '', '/app/test');
    const manager = new HighlightManager(new NoteClient([targetRecord()]));
    await manager.init();
    expect(marks()[0].classList).not.toContain(HIGHLIGHT_ANNOTATED_CLASS);

    await saveNote('Remember this');
    expect(marks()[0].classList).toContain(HIGHLIGHT_ANNOTATED_CLASS);
    expect(marks()[0].title).toBe('Remember this');

    await saveNote('   ');
    expect(marks()[0].classList).not.toContain(HIGHLIGHT_ANNOTATED_CLASS);
    expect(marks()[0].hasAttribute('title')).toBe(false);
    manager.destroy();
  });
});

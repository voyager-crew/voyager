import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bindNativeConversationRow, type NativeRowSelection } from '../nativeConversationDrag';
import {
  extractConversationData,
  extractConversationId,
  extractConversationIdFromElement,
  extractNativeConversationId,
} from '../nativeConversationIds';
import { findNativeConversationElement } from '../nativeSidebarDom';
import { mountReactGeminiSidebar } from './reactSidebarFixture';

const HEX = '00000000000abc12';

function reactRow(attribute: string | null, href: string | null): HTMLElement {
  const row = document.createElement('div');
  row.dataset.testId = 'conversation';
  const link = document.createElement('a');
  if (attribute !== null) link.setAttribute('data-conversation-id', attribute);
  if (href !== null) link.setAttribute('href', href);
  row.append(link);
  document.body.append(row);
  return row;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('rebuilt sidebar row ids (#1113)', () => {
  it.each([
    ['c_ prefixed attribute', `c_${HEX}`, null],
    ['bare hex attribute', HEX, null],
    ['upper-case attribute', HEX.toUpperCase(), null],
    ['href only', null, `/app/${HEX}`],
    ['c_ prefixed href', null, `/app/c_${HEX}`],
    ['malformed attribute, valid href', 'conversation-1', `/app/${HEX}`],
  ])('reads %s as the stored form', (_name, attribute, href) => {
    const row = reactRow(attribute, href);
    expect(extractConversationId(row)).toBe(`c_${HEX}`);
    expect(extractConversationIdFromElement(row)).toBe(HEX);
    expect(extractNativeConversationId(row)).toBe(HEX);
    expect(extractConversationData(row, true).url).toBe(`${location.origin}/app/${HEX}`);
  });

  it('files no row whose only id has the wrong shape', () => {
    for (const value of ['conversation-1', 'c_xyz', '12ab', `${HEX}/x`]) {
      const row = reactRow(value, null);
      expect(extractConversationId(row)).toBe('');
      expect(extractConversationIdFromElement(row)).toBeUndefined();
      expect(extractNativeConversationId(row)).toBeNull();
    }
  });

  it('keeps jslog first and unchanged on Angular rows', () => {
    const row = reactRow(`c_${'f'.repeat(16)}`, `/app/${'e'.repeat(16)}`);
    row.setAttribute('jslog', `["c_${HEX}",null]`);
    expect(extractConversationId(row)).toBe(`c_${HEX}`);
    expect(extractConversationIdFromElement(row)).toBe(HEX);
  });

  it('finds the row a stored id names', () => {
    const { sidenav, rows, ids } = mountReactGeminiSidebar({ href: false });
    expect(findNativeConversationElement(sidenav, `c_${ids[1]}`)).toBe(rows[1]);
  });
});

describe('rebuilt sidebar drag (#1113)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts an html5 folder drag from a row with the stored id', () => {
    const { rows, ids } = mountReactGeminiSidebar({ href: false });
    const selected = new Set<string>();
    const selection: NativeRowSelection = {
      longPressMs: 500,
      schedule: (callback, delay) => window.setTimeout(callback, delay),
      clearTimer: (timer) => window.clearTimeout(timer),
      isBatchDeleting: () => false,
      isMultiSelectMode: () => false,
      isSelected: (id) => selected.has(id),
      selectedIds: () => [...selected],
      enterMultiSelect: () => {},
      toggle: () => {},
      selectOnly: (id) => {
        selected.clear();
        selected.add(id);
      },
      refresh: () => {},
      endDrag: () => selected.clear(),
      accountIsolationEnabled: () => true,
      findConversationElement: () => null,
      setDragImage: () => {},
    };
    expect(bindNativeConversationRow(rows[0], () => selection)).not.toBeNull();
    const setData = vi.fn();
    const event = new Event('dragstart', { bubbles: true }) as DragEvent;
    Object.defineProperty(event, 'dataTransfer', {
      value: { effectAllowed: '', setData, setDragImage: vi.fn() },
    });
    rows[0].querySelector('a')!.dispatchEvent(event);
    const [, json] = setData.mock.calls.find(([type]) => type === 'application/json')!;
    const data = JSON.parse(json);
    expect(data.conversationId).toBe(`c_${ids[0]}`);
    expect(data.url).toBe(`${location.origin}/app/${ids[0]}`);
  });
});

import { describe, expect, it } from 'vitest';

import { isPinned, pinGroupOf, pinnedCount, sortPinnedFirst, togglePin } from '../promptPinning';

type Item = { id: string; pinnedAt?: number | null; updatedAt?: number };

const ids = (items: Item[]) => items.map((item) => item.id);

describe('sortPinnedFirst', () => {
  it('lifts pinned prompts above the rest, keeping each group in array order', () => {
    const items: Item[] = [
      { id: 'a' },
      { id: 'b', pinnedAt: 5 },
      { id: 'c' },
      { id: 'd', pinnedAt: 1 },
      { id: 'e', pinnedAt: 9 },
    ];

    expect(ids(sortPinnedFirst(items))).toEqual(['b', 'd', 'e', 'a', 'c']);
  });

  it('returns the input untouched when a divider would have nothing to divide', () => {
    const none: Item[] = [{ id: 'a' }, { id: 'b' }];
    const all: Item[] = [
      { id: 'a', pinnedAt: 1 },
      { id: 'b', pinnedAt: 2 },
    ];

    expect(sortPinnedFirst(none)).toBe(none);
    expect(sortPinnedFirst(all)).toBe(all);
  });
});

describe('togglePin', () => {
  it('records each pin change for cloud merge without modifying the previous version', () => {
    const items: Item[] = [{ id: 'a', updatedAt: 10 }];
    const pinned = togglePin(items, 'a', 500);
    const unpinned = togglePin(pinned, 'a', 900);

    expect(items).toEqual([{ id: 'a', updatedAt: 10 }]);
    expect(pinned[0]).toMatchObject({ pinnedAt: 500, updatedAt: 500 });
    expect(isPinned(pinned[0])).toBe(true);
    // An absent timestamp would let an older pin survive a merge.
    expect(unpinned[0]).toMatchObject({ pinnedAt: null, updatedAt: 900 });
    expect(isPinned(unpinned[0])).toBe(false);
    expect(isPinned(togglePin(unpinned, 'a', 950)[0])).toBe(true);
  });

  it('leaves the array alone when the id is gone', () => {
    const items: Item[] = [{ id: 'a' }];
    expect(togglePin(items, 'missing', 1)).toBe(items);
  });
});

describe('pinnedCount and pinGroupOf', () => {
  const items: Item[] = [{ id: 'a', pinnedAt: 1 }, { id: 'b' }];

  it('counts the pinned group', () => {
    expect(pinnedCount(items)).toBe(1);
    expect(pinnedCount([])).toBe(0);
  });

  it('groups a prompt so a drag cannot cross the divider', () => {
    expect(pinGroupOf(items, 'a')).toBe('pinned');
    expect(pinGroupOf(items, 'b')).toBe('rest');
    expect(pinGroupOf(items, 'missing')).toBe('rest');
  });
});

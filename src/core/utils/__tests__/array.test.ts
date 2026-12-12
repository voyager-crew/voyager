import { expect, it } from 'vitest';

import { filterTopLevel } from '../array';

it('filters nested matches without reordering siblings, disconnected trees or repeated roots', () => {
  const outer = document.createElement('article');
  outer.innerHTML = '<div><p></p></div><aside></aside>';
  const other = document.createElement('section');
  const inner = outer.querySelector('p')!;
  expect(filterTopLevel([inner, other, outer, outer])).toEqual([other, outer, outer]);
  const sibling = outer.querySelector('aside')!;
  expect(filterTopLevel([sibling, inner])).toEqual([sibling, inner]);
  expect(filterTopLevel([])).toEqual([]);
});

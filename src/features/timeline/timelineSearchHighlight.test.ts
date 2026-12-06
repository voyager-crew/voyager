import { expect, it } from 'vitest';

import { clearSearchHighlights, highlightSearchText } from './timelineSearchHighlight';

it('wraps literal matches at their original text offsets after a capital dotted I', () => {
  const text = document.createElement('p');
  text.textContent = 'a.İa.';
  highlightSearchText([text], 'a.');
  expect(Array.from(text.querySelectorAll('mark'), (mark) => mark.textContent)).toEqual([
    'a.',
    'a.',
  ]);
  clearSearchHighlights(text);
  expect(text.textContent).toBe('a.İa.');
});

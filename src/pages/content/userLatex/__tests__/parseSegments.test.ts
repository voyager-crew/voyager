import { describe, expect, it } from 'vitest';

import { parseSegments } from '../index';

describe('parseSegments', () => {
  it('returns no segments for an empty string', () => {
    expect(parseSegments('')).toEqual([]);
  });

  it.each(['Hello world', 'only $one dollar', 'only $$unclosed', '$$ nothing'])(
    'leaves text with no matching delimiters intact: %s',
    (value) => {
      expect(parseSegments(value)).toEqual([{ kind: 'text', value }]);
    },
  );

  describe('inline math ($...$)', () => {
    it.each(['E=mc^2', 'x^2 + y^2 = r^2', '\\alpha + \\beta', '2x+1', '10^2', '3\\times 4'])(
      'parses %s between single dollar signs',
      (value) => {
        expect(parseSegments(`$${value}$`)).toEqual([{ kind: 'math', value, display: false }]);
      },
    );

    it('parses text with inline math in the middle', () => {
      const result = parseSegments('The formula $E=mc^2$ is famous');
      expect(result).toEqual([
        { kind: 'text', value: 'The formula ' },
        { kind: 'math', value: 'E=mc^2', display: false },
        { kind: 'text', value: ' is famous' },
      ]);
    });

    it('parses multiple inline math segments', () => {
      const result = parseSegments('$a$ and $b$');
      expect(result).toEqual([
        { kind: 'math', value: 'a', display: false },
        { kind: 'text', value: ' and ' },
        { kind: 'math', value: 'b', display: false },
      ]);
    });
  });

  describe('display math ($$...$$)', () => {
    it('parses simple display math', () => {
      const result = parseSegments('$$\\sum_{i=1}^{n} i$$');
      expect(result).toEqual([{ kind: 'math', value: '\\sum_{i=1}^{n} i', display: true }]);
    });

    it('parses text with display math', () => {
      const result = parseSegments('Here: $$x^2$$ done');
      expect(result).toEqual([
        { kind: 'text', value: 'Here: ' },
        { kind: 'math', value: 'x^2', display: true },
        { kind: 'text', value: ' done' },
      ]);
    });
  });

  describe('currency', () => {
    it.each(['Cost $100 and $200', '$5$', '$3.50$'])(
      'keeps %s as a single text segment',
      (value) => {
        expect(parseSegments(value)).toEqual([{ kind: 'text', value }]);
      },
    );

    // The following formula exposes a currency token incorrectly treated as an opening delimiter.
    it.each(['I paid $5', 'Worth $100K', 'Revenue $5M', '$5$', '$10 and $20', '$1,000.50'])(
      'preserves the formula after %s',
      (amount) => {
        expect(parseSegments(`${amount} and $x^2$ today`)).toEqual([
          { kind: 'text', value: `${amount} and ` },
          { kind: 'math', value: 'x^2', display: false },
          { kind: 'text', value: ' today' },
        ]);
      },
    );
  });

  describe('adjacent delimiters', () => {
    it('handles inline $ not matching $$ delimiters', () => {
      // $x$ followed by $$y$$ — inline should not consume the $$ boundary
      const result = parseSegments('$x$ and $$y$$');
      expect(result).toEqual([
        { kind: 'math', value: 'x', display: false },
        { kind: 'text', value: ' and ' },
        { kind: 'math', value: 'y', display: true },
      ]);
    });

    it('does not let inline $ close on a $$ boundary', () => {
      // $x + $$y$$ — the inline $ should not close at the first $ of $$
      const result = parseSegments('$x + $$y$$');
      // The $ at position 0 cannot find a standalone closing $, so it's text
      // Then $$y$$ is parsed as display math
      expect(result).toEqual([
        { kind: 'text', value: '$x + ' },
        { kind: 'math', value: 'y', display: true },
      ]);
    });
  });
});

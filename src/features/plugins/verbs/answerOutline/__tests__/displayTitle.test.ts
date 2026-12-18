import { describe, expect, it } from 'vitest';

import { displayTitle } from '../parse';

describe('displayTitle', () => {
  it('drops a trailing colon from a bold-lead title', () => {
    expect(displayTitle('1. Bubble sort:')).toBe('1. Bubble sort');
    expect(displayTitle('第 1 题：')).toBe('第 1 题');
  });

  it('resolves common TeX escapes and symbols kept from inline formulas', () => {
    expect(displayTitle('Raise prices by 15\\%')).toBe('Raise prices by 15%');
    expect(displayTitle('Simplify 2^3 \\times 2^4')).toBe('Simplify 2^3 × 2^4');
    expect(displayTitle('Evaluate \\log_2(32)')).toBe('Evaluate \\log_2(32)');
  });

  it('keeps the original text when cleanup would leave nothing', () => {
    expect(displayTitle(':')).toBe(':');
  });
});

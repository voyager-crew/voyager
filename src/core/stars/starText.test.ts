import { expect, it } from 'vitest';

import { capStarText } from './starText';

const limit = 16 * 1024;

it.each(['a', '中', '🚀', 'a🚀中'])('keeps the longest whole UTF-8 prefix for %s', (unit) => {
  const source = unit.repeat(limit + 1);
  const clipped = capStarText(source);
  const size = (text: string) => new TextEncoder().encode(text).byteLength;
  expect(source.startsWith(clipped)).toBe(true);
  expect(clipped).not.toMatch(/[\uD800-\uDBFF]$/);
  expect(size(clipped)).toBeLessThanOrEqual(limit);
  const next = String.fromCodePoint(source.codePointAt(clipped.length)!);
  expect(size(clipped + next)).toBeGreaterThan(limit);
});

it('keeps exactly fitting emoji and stops before one that would be split', () => {
  const prefix = 'a'.repeat(limit - 4);
  expect(capStarText(prefix + '🚀!')).toBe(prefix + '🚀');
  expect(capStarText(prefix + '中🚀')).toBe(prefix + '中');
});

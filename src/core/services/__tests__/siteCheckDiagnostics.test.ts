import { afterEach, describe, expect, it } from 'vitest';

import {
  DIAGNOSTIC_LIMITS,
  collectSiteCheckDiagnostics,
  describeIdShape,
  formatHistogram,
  registerSiteCheckDiagnostics,
  resetSiteCheckDiagnosticsForTest,
} from '../siteCheckDiagnostics';

afterEach(() => resetSiteCheckDiagnosticsForTest());

describe('site check diagnostics registry', () => {
  it('collects nothing until a provider registers, and forgets it on unregister', () => {
    expect(collectSiteCheckDiagnostics()).toEqual([]);
    const unregister = registerSiteCheckDiagnostics('demo', () => ({
      rows: [
        { key: 'mounted', value: true },
        { key: 'turns', value: 3 },
        { key: 'kind', value: 'react' },
        { key: 'started', value: null },
      ],
    }));
    expect(collectSiteCheckDiagnostics()).toEqual([
      {
        name: 'demo',
        rows: [
          { key: 'mounted', value: 'yes' },
          { key: 'turns', value: '3' },
          { key: 'kind', value: 'react' },
          { key: 'started', value: '—' },
        ],
      },
    ]);
    unregister();
    expect(collectSiteCheckDiagnostics()).toEqual([]);
  });

  it('lets a newer provider replace one of the same name, and an old unregister leave it', () => {
    const first = registerSiteCheckDiagnostics('demo', () => ({ rows: [{ key: 'v', value: 1 }] }));
    registerSiteCheckDiagnostics('demo', () => ({ rows: [{ key: 'v', value: 2 }] }));
    first();
    expect(collectSiteCheckDiagnostics()[0].rows).toEqual([{ key: 'v', value: '2' }]);
  });

  it('turns a throwing provider into an error row without losing the others', () => {
    registerSiteCheckDiagnostics('broken', () => {
      throw new Error('alice@example.com');
    });
    registerSiteCheckDiagnostics('fine', () => ({ rows: [{ key: 'ok', value: true }] }));
    expect(collectSiteCheckDiagnostics()).toEqual([
      { name: 'broken', rows: [{ key: 'provider', value: 'error' }] },
      { name: 'fine', rows: [{ key: 'ok', value: 'yes' }] },
    ]);
  });

  it('withholds values and keys outside the safe vocabulary and caps sizes', () => {
    registerSiteCheckDiagnostics('demo', () => ({
      rows: [
        { key: 'email', value: 'alice@example.com' },
        { key: 'url', value: 'https://gemini.google.com/app/abc?x=1' },
        { key: 'quote', value: 'He said "hi"' },
        { key: 'Bad key!', value: 1 },
        { key: 'long', value: 'a'.repeat(400) },
        { key: 'nan', value: Number.NaN },
        ...Array.from({ length: 40 }, (_, i) => ({ key: `row${i}`, value: i })),
      ],
      structure: ['div[role=menu]', '  span"secret"', ...Array.from({ length: 80 }, () => '  div')],
    }));
    const [section] = collectSiteCheckDiagnostics();
    const value = (key: string) => section.rows.find((row) => row.key === key)?.value;
    expect(value('email')).toBe('withheld');
    expect(value('url')).toBe('withheld');
    expect(value('quote')).toBe('withheld');
    expect(section.rows.some((row) => row.key === 'Bad key!')).toBe(false);
    expect(value('long')).toHaveLength(DIAGNOSTIC_LIMITS.value);
    expect(value('nan')).toBe('withheld');
    expect(section.rows).toHaveLength(DIAGNOSTIC_LIMITS.rows);
    expect(section.structure?.[1]).toBe('  withheld');
    expect(section.structure).toHaveLength(DIAGNOSTIC_LIMITS.structureLines);
    expect(section.structureTruncated).toBe(true);
  });

  it('rejects a provider name outside the closed form', () => {
    expect(() => registerSiteCheckDiagnostics('Alice Example', () => ({ rows: [] }))).toThrow();
  });
});

describe('id shapes and histograms', () => {
  it('names an id by its shape, never its value', () => {
    expect(describeIdShape('r_0123456789abcdef')).toBe('r_hex16');
    expect(describeIdShape('0123456789ABCDEF')).toBe('hex16');
    expect(describeIdShape('')).toBe('empty');
    const other = describeIdShape('Turn_42-xyz:9');
    expect(other).toBe('other(len 13: lower+upper+digit+_+-+:)');
    expect(other).not.toContain('42');
  });

  it('formats counts most frequent first, capped', () => {
    expect(formatHistogram(['1/1', '1/1', '3/3', '1/1'])).toBe('1/1 ×3, 3/3 ×1');
    expect(formatHistogram([])).toBe('none');
    expect(formatHistogram(['a', 'b', 'c'], 2)).toBe('a ×1, b ×1, +1 more');
  });
});

import { describe, expect, it } from 'vitest';

import { computeNudgeDomains, normalizeIconResourcePath } from '../promptNudge';

describe('computeNudgeDomains', () => {
  it('nudges each distinct plugin site until the user enables it, regardless of case', () => {
    const sites = ['ChatGPT.com', 'claude.ai', 'chatgpt.com', ''];
    expect(computeNudgeDomains(sites, [])).toEqual(['chatgpt.com', 'claude.ai']);
    expect(computeNudgeDomains(sites, ['CHATGPT.COM'])).toEqual(['claude.ai']);
    expect(computeNudgeDomains(sites, ['chatgpt.com', 'claude.ai'])).toEqual([]);
  });

  it('covers subdomains of an enabled parent while still nudging lookalikes', () => {
    const sites = new Set(['chat.deepseek.com', 'chat.evildeepseek.com']);
    expect(computeNudgeDomains(sites, new Set(['deepseek.com']))).toEqual([
      'chat.evildeepseek.com',
    ]);
  });
});

describe('normalizeIconResourcePath', () => {
  it('resolves dev and packaged icons relative to the extension root', () => {
    expect(normalizeIconResourcePath('/icon-32.png')).toBe('icon-32.png');
    expect(normalizeIconResourcePath('public/dev-icon-32.png')).toBe('dev-icon-32.png');
    expect(normalizeIconResourcePath('icon-128.png')).toBe('icon-128.png');
  });
});

import { afterEach, describe, expect, it } from 'vitest';

import { buildVoyagerDiagnostics } from '@/core/services/DiagnosticsExportService';
import {
  registerSiteCheckDiagnostics,
  resetSiteCheckDiagnosticsForTest,
} from '@/core/services/siteCheckDiagnostics';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { buildIssueUrl } from './issueLink';
import {
  SITE_CHECK_FORMAT,
  type SiteCheckReport,
  buildSiteCheckReport,
  formatSiteCheckMarkdown,
  serializeSiteCheckReport,
} from './report';

const gemini = requireBundledSiteAdapter('gemini');
const diagnostics = buildVoyagerDiagnostics({
  extensionVersion: '2.3.9',
  buildTarget: 'chrome',
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
  platform: 'Win32',
});

function report() {
  return buildSiteCheckReport({
    url: 'https://gemini.google.com/app/26dfc929fd75fe3d',
    doc: document,
    adapter: gemini,
    results: [],
    statuses: [{ id: 'voyager.gemini-message-timestamps', version: '1.0.0', kind: 'mounted' }],
    picked: null,
    now: new Date('2026-12-04T00:00:00Z'),
    diagnostics,
  });
}

afterEach(() => resetSiteCheckDiagnosticsForTest());

describe('site check diagnostics section', () => {
  it('is absent from the JSON and the Markdown when no provider registered', () => {
    const built = report();
    expect(built.format).toBe(SITE_CHECK_FORMAT);
    expect('diagnostics' in built).toBe(false);
    expect(serializeSiteCheckReport(built)).not.toContain('"diagnostics"');
    expect(formatSiteCheckMarkdown(built)).not.toContain('#### Diagnostics');
  });

  it('carries each provider in the JSON and as a table before the pick in the Markdown', () => {
    registerSiteCheckDiagnostics('gemini-timestamps', () => ({
      rows: [
        { key: 'interface', value: 'react' },
        { key: 'collector mounted', value: true },
        { key: 'turn markers', value: 7 },
      ],
    }));
    registerSiteCheckDiagnostics('gemini-default-model', () => ({
      rows: [{ key: 'open menus', value: 1 }],
      structure: ['div[role=menu]', '  div[role=menuitemradio][aria-checked=true]'],
      structureTruncated: true,
    }));
    const built = report();
    const json = JSON.parse(serializeSiteCheckReport(built));
    expect(json.format).toBe('voyager.site-check.v1');
    expect(json.diagnostics.map((section: { name: string }) => section.name)).toEqual([
      'gemini-default-model',
      'gemini-timestamps',
    ]);
    expect(json.diagnostics[1].rows).toContainEqual({ key: 'collector mounted', value: 'yes' });

    const markdown = formatSiteCheckMarkdown(built);
    const section = markdown.indexOf('#### Diagnostics');
    const picked = markdown.indexOf('#### Picked element');
    const plugins = markdown.indexOf('<summary>Plugins on this page (1)</summary>');
    expect(section).toBeGreaterThan(-1);
    expect(picked).toBeGreaterThan(section);
    expect(plugins).toBeGreaterThan(picked);
    expect(markdown).toContain(
      '**gemini-timestamps**\n\n| Key | Value |\n| --- | --- |\n| interface | react |\n| collector mounted | yes |\n| turn markers | 7 |',
    );
    expect(markdown).toContain(
      '```text\ndiv[role=menu]\n  div[role=menuitemradio][aria-checked=true]\n```\n\n_Structure truncated at the size limit._',
    );
  });

  it('keeps the check working when a provider throws', () => {
    registerSiteCheckDiagnostics('gemini-timestamps', () => {
      throw new Error('boom');
    });
    const built = report();
    expect(built.diagnostics).toEqual([
      { name: 'gemini-timestamps', rows: [{ key: 'provider', value: 'error' }] },
    ]);
    expect(formatSiteCheckMarkdown(built)).toContain('| provider | error |');
  });

  it('never puts diagnostics into the prefilled issue URL', () => {
    registerSiteCheckDiagnostics('gemini-timestamps', () => ({
      rows: Array.from({ length: 30 }, (_, i) => ({ key: `row${i}`, value: 'x'.repeat(150) })),
    }));
    const url = buildIssueUrl(report());
    expect(url).not.toContain('row1');
    expect(url.length).toBeLessThan(1000);
  });
});

describe('site check Markdown shape', () => {
  const row = (
    source: string,
    name: string,
    selector: string,
    verdict: SiteCheckReport['selectors'][number]['verdict'] = 'ok',
  ) => ({
    source,
    name,
    selector,
    count: verdict === 'ok' ? 3 : 0,
    expect: 'conversation' as const,
    verdict,
  });

  it('says a selector once for every plugin reading it, and folds the healthy ones', () => {
    const built = {
      ...report(),
      selectors: [
        row('site', 'assistantTurn', 'model-response'),
        row('voyager.gemini-export', 'assistantTurn', 'model-response'),
        row('voyager.gemini-mermaid', 'assistantTurn', 'model-response'),
        row('site', 'composer', 'rich-textarea', 'missing'),
      ],
    };
    const markdown = formatSiteCheckMarkdown(built);
    expect(markdown.match(/`model-response`/g)).toHaveLength(1);
    expect(markdown).toContain('| site, export, mermaid | assistantTurn | 3 |');
    const broken = markdown.indexOf('| site | composer | 0 |');
    const folded = markdown.indexOf(
      '<summary>Other selectors (1 distinct, 4 checked in all)</summary>',
    );
    expect(broken).toBeGreaterThan(-1);
    expect(folded).toBeGreaterThan(broken);
    expect(markdown).toContain(`<!-- ${SITE_CHECK_FORMAT} -->`);
  });

  it('does not call a conversation page healthy when no message area showed', () => {
    const built = {
      ...report(),
      selectors: [
        { ...row('site', 'userTurn', 'user-query'), count: 0, verdict: 'not-here' as const },
      ],
    };
    const markdown = formatSiteCheckMarkdown(built);
    expect(markdown).toContain('**No message area showed on this conversation page**');
    expect(markdown).not.toContain('Every selector expected on this page matched');
  });
});

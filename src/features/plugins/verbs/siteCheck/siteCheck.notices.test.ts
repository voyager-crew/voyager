// @vitest-environment-options { "url": "https://gemini.google.com/app/26dfc929fd75fe3d" }
/**
 * The notices that open the site check on Gemini (#1113): reload the tab when the
 * MAIN-world history observer is missing or old, open a chat off a conversation
 * route. Other sites never get one, so their panel and report stay as they were.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { HISTORY_OBSERVER_ATTR } from '@/core/gemini/historyObserverMarker';
import { buildVoyagerDiagnostics } from '@/core/services/DiagnosticsExportService';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import type { SiteAdapter } from '../../types';
import { checkPage } from './index';
import { siteCheckNotices } from './notices';
import { renderPanel } from './panel';
import {
  siteCheckOutcome,
  buildSiteCheckReport,
  formatSiteCheckMarkdown,
  serializeSiteCheckReport,
} from './report';

const RELOAD =
  'Reload this Gemini tab (Ctrl+Shift+R, or Cmd+Shift+R on Mac), then run the site check again.';
const OPEN_CHAT = 'Open one of your chats, then run the site check.';
const CHAT = 'https://gemini.google.com/app/26dfc929fd75fe3d';

const diagnostics = buildVoyagerDiagnostics({
  extensionVersion: '2.4.1',
  buildTarget: 'chrome',
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  platform: 'MacIntel',
});

function setObserver(value: string | null): void {
  if (value === null) document.documentElement.removeAttribute(HISTORY_OBSERVER_ATTR);
  else document.documentElement.setAttribute(HISTORY_OBSERVER_ATTR, value);
}

function report(adapter: SiteAdapter, url: string) {
  return buildSiteCheckReport({
    url,
    doc: document,
    adapter,
    results: [],
    statuses: [],
    picked: null,
    now: new Date('2026-12-09T00:00:00Z'),
    diagnostics,
    featureDiagnostics: [],
  });
}

const noop = () => {};

function panelOf(built: ReturnType<typeof report>): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  return renderPanel(root, document, built, {
    rerun: noop,
    pick: noop,
    copy: noop,
    download: noop,
    openIssue: noop,
    close: noop,
  });
}

const noticeTexts = (panel: HTMLElement) =>
  [...panel.querySelectorAll('.gv-sc-notice')].map((node) => node.textContent);

afterEach(() => {
  setObserver(null);
  document.body.innerHTML = '';
});

describe('site check notices on Gemini', () => {
  const gemini = requireBundledSiteAdapter('gemini');

  it.each([
    ['absent', null],
    ['old', '2'],
  ])('asks for a reload when the history observer is %s', (_state, marker) => {
    setObserver(marker);
    const built = report(gemini, CHAT);
    expect(built.notices).toEqual(['reload-tab']);
    const markdown = formatSiteCheckMarkdown(built);
    expect(markdown.split('\n')[0]).toBe(`> ⚠️ **${RELOAD}**`);
    expect(markdown).toContain('### Voyager site check');

    const panel = panelOf(built);
    expect(noticeTexts(panel)).toEqual([RELOAD]);
    // First thing in the body, announced, and copying still offered.
    const first = panel.querySelector('.gv-sc-body')?.firstElementChild;
    expect(first?.className).toBe('gv-sc-notice');
    expect(first?.getAttribute('role')).toBe('alert');
    expect([...panel.querySelectorAll('button')].some((b) => b.textContent === 'Copy report')).toBe(
      true,
    );
  });

  it('on Firefox asks for a reload only for an old observer, not a missing one', () => {
    setObserver(null);
    expect(siteCheckNotices('gemini', CHAT, document, 'firefox')).toEqual([]);
    setObserver('2');
    expect(siteCheckNotices('gemini', CHAT, document, 'firefox')).toEqual(['reload-tab']);
    setObserver(null);
    expect(siteCheckNotices('gemini', CHAT, document, 'chrome')).toEqual(['reload-tab']);
  });

  it('asks to open a chat off a conversation route', () => {
    setObserver('3');
    const built = report(gemini, 'https://gemini.google.com/mystuff');
    expect(built.notices).toEqual(['open-chat']);
    expect(formatSiteCheckMarkdown(built).split('\n')[0]).toBe(`> ⚠️ **${OPEN_CHAT}**`);
    expect(noticeTexts(panelOf(built))).toEqual([OPEN_CHAT]);
  });

  it('puts the reload first when both apply', () => {
    const built = report(gemini, 'https://gemini.google.com/mystuff');
    expect(built.notices).toEqual(['reload-tab', 'open-chat']);
    expect(formatSiteCheckMarkdown(built).split('\n').slice(0, 3)).toEqual([
      `> ⚠️ **${RELOAD}**`,
      '',
      `> ⚠️ **${OPEN_CHAT}**`,
    ]);
  });

  it('shows nothing new with the current observer on a chat', () => {
    setObserver('3');
    const built = report(gemini, CHAT);
    expect('notices' in built).toBe(false);
    expect(serializeSiteCheckReport(built)).not.toContain('"notices"');
    expect(formatSiteCheckMarkdown(built).startsWith('### Voyager site check')).toBe(true);
    expect(noticeTexts(panelOf(built))).toEqual([]);
  });

  it('surfaces a feature failure even when every selector matched', () => {
    setObserver('3');
    const built = buildSiteCheckReport({
      url: CHAT,
      doc: document,
      adapter: gemini,
      results: [],
      statuses: [],
      picked: null,
      diagnostics,
      featureDiagnostics: [{ name: 'gemini-timestamps', rows: [], warning: 'timestamp-write' }],
    });
    expect(siteCheckOutcome(built)).toBe('broken');
    expect(noticeTexts(panelOf(built))).toEqual([
      'Voyager could not save message times for this chat.',
    ]);
    expect(formatSiteCheckMarkdown(built)).toContain(
      'Voyager could not save message times for this chat.',
    );
  });

  it('reads the marker and the route from the page when the check runs', () => {
    setObserver('2');
    const { report: built } = checkPage(
      { doc: document, adapter: gemini, pluginId: 'voyager.gemini-site-check' },
      null,
    );
    expect(built.notices).toEqual(['reload-tab']);
  });
});

describe('site check notices elsewhere', () => {
  it.each(['chatgpt', 'claude', 'aistudio', 'deepseek'])(
    'never adds one on %s, even with no observer marker off a chat',
    (id) => {
      setObserver(null);
      const built = report(requireBundledSiteAdapter(id), 'https://example.test/settings');
      expect('notices' in built).toBe(false);
      expect(formatSiteCheckMarkdown(built).startsWith('### Voyager site check')).toBe(true);
      const panel = panelOf(built);
      expect(panel.querySelector('.gv-sc-notice')).toBeNull();
      expect(panel.querySelector('.gv-sc-body')?.firstElementChild?.className).toBe('gv-sc-note');
    },
  );
});

// @vitest-environment-options { "url": "https://chatgpt.com/c/example-thread" }
import { afterEach, expect, it, vi } from 'vitest';

import {
  collectSiteCheckDiagnostics,
  resetSiteCheckDiagnosticsForTest,
} from '@/core/services/siteCheckDiagnostics';
import { bridgeError } from '@/features/bridge/protocol';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { checkPage } from '@/features/plugins/verbs/siteCheck';
import {
  formatSiteCheckMarkdown,
  siteCheckOutcome,
} from '@/features/plugins/verbs/siteCheck/report';

import { observeBridge, observeExport, observeTimeline } from '../health';
import { loadConversationReader } from '../readers';

afterEach(() => {
  document.documentElement.removeAttribute('data-theme-user-id');
  document.documentElement.removeAttribute('data-theme-account-id');
  history.replaceState(null, '', '/c/example-thread');
  document.body.replaceChildren();
  vi.restoreAllMocks();
  resetSiteCheckDiagnosticsForTest();
});

const site = requireBundledSiteAdapter('chatgpt');
const context = { doc: document, adapter: site, pluginId: 'voyager.chatgpt-site-check' };

it('publishes only operation and result codes, including failures that a selector count cannot detect', () => {
  const complete = observeBridge('chatgpt', 'composer.send');
  complete({
    ok: false,
    error: bridgeError('send-unverified', 'the original untrusted request', {
      input: 'private text',
    }),
  });
  const attempted = observeExport('chatgpt');
  attempted('unknown', 7);
  attempted('failed');
  const { report } = checkPage(context, null);
  expect(report.notices).toEqual(expect.arrayContaining(['bridge-failure', 'export-failure']));
  expect(siteCheckOutcome(report)).toBe('broken');
  const text = formatSiteCheckMarkdown(report);
  expect(text).toContain('send-unverified');
  expect(text).toContain('messages | 7');
  expect(text).not.toMatch(/untrusted|private text|example-thread/);
  const second = observeBridge('chatgpt', 'turns.read');
  second({ ok: true, data: { answer: 'private text' } });
  complete({ ok: false, error: bridgeError('unverified', 'ignored') });
  observeExport('chatgpt')('cancelled');
  expect(collectSiteCheckDiagnostics().some((d) => d.warning)).toBe(false);
});

it('clears old status on a workspace change, loss of evidence, route change or teardown', () => {
  const root = document.documentElement;
  root.setAttribute('data-theme-user-id', 'user');
  root.setAttribute('data-theme-account-id', 'team-1');
  observeExport('chatgpt')('failed');
  expect(collectSiteCheckDiagnostics()).toHaveLength(1);
  root.setAttribute('data-theme-account-id', 'team-2');
  expect(collectSiteCheckDiagnostics()).toHaveLength(0);
  observeExport('chatgpt')('reading');
  root.removeAttribute('data-theme-user-id');
  expect(collectSiteCheckDiagnostics()).toHaveLength(0);
  const controller = new AbortController();
  observeTimeline('chatgpt', controller.signal)(2, 6, true);
  expect(collectSiteCheckDiagnostics()).toHaveLength(1);
  controller.abort();
  expect(collectSiteCheckDiagnostics()).toHaveLength(0);
  const done = observeBridge('chatgpt', 'turns.waitReply');
  history.replaceState(null, '', '/c/another');
  done({ ok: false, error: bridgeError('unverified', 'old') });
  expect(collectSiteCheckDiagnostics()).toHaveLength(0);
  history.replaceState(null, '', '/c/example-thread');
  expect(collectSiteCheckDiagnostics()).toHaveLength(0);
});

it('counts an active plugin with no targets without accessing messages or including account data', async () => {
  document.body.innerHTML =
    '<main><div data-autoscroll-container="true"><p data-testid="user-message">PRIVATE_TEXT</p></div></main>';
  const adapter = requireBundledSiteAdapter('claude');
  const reader = await loadConversationReader(adapter);
  const content = vi.spyOn(reader, 'content');
  const { report } = checkPage(
    {
      ...context,
      adapter,
      inspectPlugins: () => ({
        manifests: [],
        statuses: [
          { id: 'plugin', kind: 'no-effect', version: '1.0.0' },
          { id: 'off', kind: 'ready', version: '1.0.0' },
        ],
      }),
    },
    null,
    reader,
  );
  expect(report.notices).toContain('plugin-targets');
  expect(report.diagnostics?.[0].rows).toContainEqual({ key: 'running plugins', value: '1' });
  expect(content).not.toHaveBeenCalled();
  expect(JSON.stringify(report)).not.toMatch(/PRIVATE_TEXT|example-thread/);
  expect(collectSiteCheckDiagnostics()).toHaveLength(0);
});

it('keeps active timeline diagnostics through hydration and resets counts on an account switch', () => {
  const controller = new AbortController();
  const update = observeTimeline('chatgpt', controller.signal);
  update(4, 12, true);
  const root = document.documentElement;
  root.setAttribute('data-theme-user-id', 'someone');
  root.setAttribute('data-theme-account-id', 'workspace');
  expect(collectSiteCheckDiagnostics()[0]?.rows).toContainEqual({ key: 'markers', value: '12' });
  root.setAttribute('data-theme-account-id', 'other');
  expect(collectSiteCheckDiagnostics()).toHaveLength(0);
  update(1, 2, false);
  expect(collectSiteCheckDiagnostics()[0]?.rows).toContainEqual({ key: 'markers', value: '2' });
  root.removeAttribute('data-theme-user-id');
  expect(collectSiteCheckDiagnostics()).toHaveLength(0);
  controller.abort();
  update(2, 4, false);
  expect(collectSiteCheckDiagnostics()).toHaveLength(0);
});

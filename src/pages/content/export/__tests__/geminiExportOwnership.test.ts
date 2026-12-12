// @vitest-environment-options { "url": "https://gemini.google.com/u/0/app/abc123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ExportFormat } from '@/features/export/types/export';
import { toastDriver } from '@/tests/toastDriver';

import { createExportRunner } from '../exportRun';
import { createPendingExportState, PENDING_EXPORT_SESSION_KEY } from '../pendingExportState';
import { geminiHistoryAccount } from '../sites/gemini';
import { createGeminiTurnSource } from '../sites/geminiTurnSource';
import {
  fakeCollector,
  fakeSite,
  renderMessages,
  dict,
  selectionBar,
  waitForSelection,
  until,
  settle,
} from './exportRunFixture';

const request = { format: ExportFormat.JSON };
const locale = { dict, lang: 'en' } as const;
function setup() {
  const messages = renderMessages();
  messages[0].hostElement.className = 'prompt';
  const page = fakeCollector(messages);
  const runner = createExportRunner({
    ...fakeSite(page),
    id: 'gemini',
    turns: createGeminiTurnSource(page),
    history: {
      account: geminiHistoryAccount,
      userSelectors: () => ['.prompt'],
      assistantSelectors: () => ['.answer'],
    },
  });
  return { page, runner };
}

function showAccount() {
  const button = document.createElement('button');
  button.dataset.email = 'sample@example.org';
  document.body.prepend(button);
  return button;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  sessionStorage.clear();
  document.body.replaceChildren();
  history.replaceState({}, '', '/u/0/app/abc123');
});

it.each(['fresh', 'resumed', 'selection'])(
  'retains the %s export through first proof on the same slot',
  async (phase) => {
    const { runner } = setup();
    if (phase === 'resumed')
      sessionStorage.setItem(
        PENDING_EXPORT_SESSION_KEY,
        JSON.stringify({
          ...createPendingExportState(request.format, location.href, Date.now()),
          attempt: 1,
        }),
      );
    const running = phase === 'resumed' ? runner.resumePending() : runner.run(request, locale);
    try {
      if (phase === 'selection') await waitForSelection();
      const account = showAccount();
      await waitForSelection();
      await vi.advanceTimersByTimeAsync(1000);
      expect(selectionBar()).not.toBeNull();
      account.dataset.email = 'other@example.org';
      await settle(running);
      expect(selectionBar()).toBeNull();
    } finally {
      runner.cancel();
      await settle(running);
    }
  },
);

it.each(['switch', 'loss', 'slot'])(
  'rejects a %s during preparation and reports the interruption',
  async (change) => {
    const { page, runner } = setup();
    const account = showAccount();
    await settle(
      runner.run(request, locale, async () => {
        if (change === 'switch') account.dataset.email = 'other@example.org';
        if (change === 'loss') account.remove();
        if (change === 'slot') history.replaceState({}, '', '/u/1/app/abc123');
      }),
    );
    expect(page.snapshotOpenCanvasDocs).not.toHaveBeenCalled();
    expect(toastDriver.all()).toMatchObject([{ tone: 'error' }]);
  },
);

it.each(['cancel', 'route', 'replacement'])('retires the pending click on %s', async (reason) => {
  const { page, runner } = setup();
  const top = document.querySelector<HTMLElement>('.prompt')!;
  top.scrollIntoView = vi.fn();
  page.topUserElement = () => top;
  const running = runner.run(request, locale);
  await vi.advanceTimersByTimeAsync(50);
  expect(sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY)).toBeTruthy();
  if (reason === 'cancel') runner.cancel();
  if (reason === 'route') history.replaceState({}, '', '/u/0/app/other');
  if (reason === 'replacement') {
    const next = runner.run({ ...request, format: ExportFormat.PDF }, locale);
    await vi.advanceTimersByTimeAsync(50);
    await settle(running);
    expect(JSON.parse(sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY)!)).toMatchObject({
      format: ExportFormat.PDF,
    });
    runner.cancel();
    await settle(next);
  }
  await settle(running);
  expect(sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY)).toBeNull();
});

it.each(['same', 'other', 'missing', 'disabled'])(
  'resumes a verified click only for its account after reload (%s)',
  async (proof) => {
    const { runner, page } = setup();
    const account = showAccount();
    const top = document.querySelector<HTMLElement>('.prompt')!;
    top.scrollIntoView = vi.fn();
    const click = vi.spyOn(top, 'click');
    page.topUserElement = () => top;
    const initial = runner.run(request, locale);
    await vi.advanceTimersByTimeAsync(50);
    const stored = sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY)!;
    expect(click).toHaveBeenCalledOnce();
    expect(stored).not.toContain(account.dataset.email);
    runner.cancel();
    await settle(initial);
    account.remove();
    sessionStorage.setItem(PENDING_EXPORT_SESSION_KEY, stored);
    click.mockClear();
    const owner = new AbortController();
    const resumed = runner.resumePending(owner.signal);
    try {
      await until(() => toastDriver.all().some((t) => t.pending));
      expect(click).not.toHaveBeenCalled();
      if (proof === 'disabled') owner.abort();
      if (proof !== 'missing') {
        account.removeAttribute('data-email');
        document.body.prepend(account);
        await vi.advanceTimersByTimeAsync(10);
        account.dataset.email = proof === 'other' ? 'other@example.org' : 'sample@example.org';
      }
      if (proof === 'same') {
        await waitForSelection();
        expect(click).toHaveBeenCalledOnce();
      } else {
        if (proof === 'missing') await vi.advanceTimersByTimeAsync(15000);
        await settle(resumed);
        expect(click).not.toHaveBeenCalled();
        expect(selectionBar()).toBeNull();
        expect(toastDriver.all()).toMatchObject(proof === 'disabled' ? [] : [{ tone: 'error' }]);
      }
      expect(sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY)).toBeNull();
    } finally {
      runner.cancel();
      await settle(resumed);
    }
  },
);

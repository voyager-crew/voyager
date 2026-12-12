import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toastDriver } from '@/tests/toastDriver';

import { ExportFormat } from '../../../../features/export/types/export';
import { createExportRunner } from '../exportRun';
import type { ExportSite } from '../exportSite';
import { PENDING_EXPORT_SESSION_KEY, createPendingExportState } from '../pendingExportState';
import { dict, fakeCollector, fakeSite, settle } from './exportRunFixture';

/** Gemini-like history: the top user turn is `.u`, which the page renders late. */
function historySite(): ExportSite {
  const page = fakeCollector([]);
  page.topUserElement = () => document.querySelector<HTMLElement>('.u');
  return {
    ...fakeSite(page),
    history: { userSelectors: () => ['.u'], assistantSelectors: () => ['.a'] },
  };
}

/** A run that already clicked once and was cut short by the reload. */
function storeReloadedRun(): string {
  const state = JSON.stringify({
    ...createPendingExportState(ExportFormat.JSON, location.href, Date.now()),
    attempt: 1,
  });
  sessionStorage.setItem(PENDING_EXPORT_SESSION_KEY, state);
  return state;
}

beforeEach(() => {
  document.body.innerHTML = '';
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  sessionStorage.clear();
});

it('does not replay a pending export when Back reconstructs the same conversation', async () => {
  storeReloadedRun();
  const nav = { type: 'back_forward', name: location.href } as PerformanceNavigationTiming;
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([nav]);
  const runner = createExportRunner(historySite());
  const run = runner.resumePending();
  try {
    expect(sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY)).toBeNull();
  } finally {
    runner.cancel();
    await run;
  }
});

describe('a resumed export switched off while the page is still loading', () => {
  it.each([
    ['its mount aborts', (owner: AbortController) => owner.abort()],
    ['the runner is cancelled', (_owner: AbortController, cancel: () => void) => cancel()],
  ] as const)(
    'does not click the top turn, which could reload Gemini, when %s',
    async (_label, switchOff) => {
      storeReloadedRun();
      const runner = createExportRunner(historySite());
      const owner = new AbortController();
      const resuming = runner.resumePending(owner.signal);
      // Its progress shows as it starts waiting for the reloaded page's first user turn.
      await vi.waitFor(() => expect(toastDriver.all()).not.toHaveLength(0), { timeout: 5000 });

      switchOff(owner, runner.cancel);
      const top = document.createElement('div');
      top.className = 'u';
      top.scrollIntoView = vi.fn();
      const click = vi.spyOn(top, 'click');
      document.body.appendChild(top);
      await resuming;

      expect(click).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY)).toBeNull();
    },
  );
});

describe('a resumed export that clicks the top turn', () => {
  it('advances the stored attempt once per in-place expansion and clears it when stable', async () => {
    vi.useFakeTimers();
    try {
      const runner = createExportRunner(historySite());
      const states: unknown[] = [];
      const record = () =>
        states.push(JSON.parse(sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY) ?? 'null'));
      const top = document.createElement('div');
      top.className = 'u';
      top.scrollIntoView = vi.fn();
      const older = document.createElement('div');
      older.className = 'u';
      older.scrollIntoView = vi.fn();
      top.addEventListener('click', () => {
        record();
        top.before(older);
      });
      older.addEventListener('click', record);
      document.body.appendChild(top);

      await settle(runner.run({ format: ExportFormat.JSON }, { dict, lang: 'en' }));
      expect(states).toMatchObject([{ attempt: 1 }, { attempt: 2 }]);
      expect(sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stores the next attempt before the click, which may reload the page', async () => {
    vi.useFakeTimers();
    try {
      storeReloadedRun();
      const top = document.createElement('div');
      top.className = 'u';
      top.scrollIntoView = vi.fn();
      document.body.appendChild(top);
      const runner = createExportRunner(historySite());
      let storedAtClick: unknown = null;
      vi.spyOn(top, 'click').mockImplementation(() => {
        storedAtClick = JSON.parse(sessionStorage.getItem(PENDING_EXPORT_SESSION_KEY) ?? 'null');
        runner.cancel();
      });

      const resuming = runner.resumePending(new AbortController().signal);
      await vi.advanceTimersByTimeAsync(15_000);
      await resuming;

      expect(storedAtClick).toMatchObject({ attempt: 2 });
    } finally {
      vi.useRealTimers();
    }
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExportFormat } from '@/features/export/types/export';
import { chatgptAdapter } from '@/features/plugins/sites/adapters/chatgpt';

import { makeTurns, mountThreadFixture } from '../adapter/__tests__/chatgptThreadFixture';
import type { ChatGptCrawlTiming } from '../adapter/chatgptCrawl';
import { createChatGptTurnSource } from '../adapter/chatgptTurnSource';
import { buildChatGptAdapter } from '../adapter/platform/chatgpt';
import { throwIfExportCancelled } from '../exportCancellation';
import type { ExportSite } from '../exportSite';
import { createPendingExportState } from '../pendingExportState';
import { type PreparedSelection, runPreparedExport } from '../preparedExport';
import { fakeCollector, fakeSite } from './exportRunFixture';
import { trackMutationObservers } from './observerTracking';

let preparer: ReturnType<typeof createChatGptTurnSource>;
/** Observers that are observing right now. */
let observing: ReadonlySet<MutationObserver>;

const FAST: Partial<ChatGptCrawlTiming> = {
  pollMs: 1,
  settleMs: 4,
  mountTimeoutMs: 400,
  historyIdleMs: 25,
  historyStallMs: 150,
};

function prepare(
  site: ExportSite,
  select: (selection: PreparedSelection) => Promise<void>,
  signal = new AbortController().signal,
) {
  return runPreparedExport(
    createPendingExportState(ExportFormat.JSON, location.href, Date.now()),
    { site, signal, t: (key) => key, assertCurrent: () => throwIfExportCancelled(signal) },
    select,
  );
}

function chatGptSite(onProgress?: (turns: number) => void): ExportSite {
  const site = fakeSite(fakeCollector([]));
  return {
    ...site,
    turns: {
      ...site.turns,
      prepare: (options) => preparer.prepare({ ...options, timing: FAST, onProgress }),
    },
  };
}

beforeEach(() => {
  document.body.replaceChildren();
  preparer = createChatGptTurnSource(buildChatGptAdapter(chatgptAdapter));
  observing = trackMutationObservers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('runPreparedExport', () => {
  it('watches the ChatGPT thread during selection and stops once the session ends', async () => {
    mountThreadFixture({ turns: makeTurns(4) });
    const selections: PreparedSelection[] = [];
    await prepare(chatGptSite(), async (selection) => {
      expect(observing.size).toBeGreaterThan(0);
      expect(selection.reader.messages()).toHaveLength(8);
      expect(selection.selectAllInitially).toBe(true);
      selections.push(selection);
    });
    expect(observing.size).toBe(0);
    expect(selections[0].reader.messages()).toEqual([]);
  });

  it('stops watching the ChatGPT thread when the session fails', async () => {
    mountThreadFixture({ turns: makeTurns(4) });
    await expect(
      prepare(chatGptSite(), async () => {
        throw new Error('export failed');
      }),
    ).rejects.toThrow('export failed');
    expect(observing.size).toBe(0);
  });

  it('leaves no watch behind when the crawl is cancelled', async () => {
    const turns = makeTurns(6);
    mountThreadFixture({ turns });
    const controller = new AbortController();
    const adapter = chatGptSite((count) => {
      if (count === 2) controller.abort();
    });
    const exportSelection = vi.fn(async () => {});

    await expect(prepare(adapter, exportSelection, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });

    expect(exportSelection).not.toHaveBeenCalled();
    expect(observing.size).toBe(0);
  });

  it('leaves the export that replaced one cancelled during its scroll restore intact', async () => {
    const turns = makeTurns(6);
    mountThreadFixture({ turns });
    const first = new AbortController();
    let second: Promise<void> | null = null;
    let firstEnded: Promise<unknown> = Promise.resolve();
    const seen = { listed: 0, observing: 0 };
    const startSecond = () =>
      prepare(chatGptSite(), async ({ reader }) => {
        await firstEnded;
        seen.listed = reader.messages().length;
        seen.observing = observing.size;
      });
    // Export B starts once A has read everything: A is cancelled and restores the scroll.
    const adapter = chatGptSite((count) => {
      if (count !== turns.length || second) return;
      first.abort();
      second = startSecond();
    });

    firstEnded = prepare(adapter, async () => {}, first.signal).catch((error: unknown) => error);

    await expect(firstEnded).resolves.toMatchObject({ name: 'AbortError' });
    await second;
    expect(seen).toEqual({ listed: 12, observing: 1 });
    expect(observing.size).toBe(0);
  });

  it('ignores a release from a preparation that a newer one replaced', async () => {
    mountThreadFixture({ turns: makeTurns(3) });
    const older = await preparer.prepare({ timing: FAST });
    const newer = await preparer.prepare({ timing: FAST });

    older?.release();
    expect(newer?.messages()).toHaveLength(6);
    expect(observing.size).toBe(1);

    newer?.release();
    expect(newer?.messages()).toEqual([]);
    expect(observing.size).toBe(0);
  });

  it('does not open selection when the export is cancelled while scrolling to the top', async () => {
    const controller = new AbortController();
    const exportSelection = vi.fn(async () => {});

    const page = fakeCollector([]);
    const top = document.createElement('div');
    top.scrollIntoView = () => controller.abort();
    page.topUserElement = () => top;

    await expect(prepare(fakeSite(page), exportSelection, controller.signal)).rejects.toMatchObject(
      { name: 'AbortError' },
    );
    expect(exportSelection).not.toHaveBeenCalled();
    expect(observing.size).toBe(0);
  });

  it('scrolls to the top when the adapter does not prepare the conversation itself', async () => {
    const page = fakeCollector([]);
    const top = document.createElement('div');
    top.scrollIntoView = vi.fn();
    page.topUserElement = () => top;
    const site = fakeSite(page);
    await prepare(site, async (selection) => {
      expect(top.scrollIntoView).toHaveBeenCalledOnce();
      expect(selection).toEqual({ reader: site.turns, selectAllInitially: false });
    });
    expect(observing.size).toBe(0);
  });
});

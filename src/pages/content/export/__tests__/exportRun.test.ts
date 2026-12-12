import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { chatgptAdapter } from '@/features/plugins/sites/adapters/chatgpt';
import { confirmDriver } from '@/tests/confirmDriver';
import { toastDriver } from '@/tests/toastDriver';

import { ExportFormat } from '../../../../features/export/types/export';
import { nativeHealthReporter } from '../../nativeHealth';
import { makeTurns, mountThreadFixture } from '../adapter/__tests__/chatgptThreadFixture';
import { buildChatGptAdapter } from '../adapter/platform/chatgpt';
import type { ChatTurn, ConversationCollector } from '../conversationCollector';
import type { ExportTurnSession } from '../exportSite';
import { PENDING_EXPORT_SESSION_KEY, createPendingExportState } from '../pendingExportState';
import { createChatGptExportSite } from '../sites/chatgpt';
import {
  clickBarAction,
  dict,
  fakeCollector,
  fakeSite,
  preparedSession,
  renderMessages,
  selectionBar,
  settle,
  until,
  waitForSelection,
} from './exportRunFixture';

const written = vi.hoisted(() => vi.fn());

vi.mock('../generatedUiScreenshots', () => ({
  captureGeneratedUiScreenshots: vi.fn(async () => {}),
  ensureGeneratedUiScreenshotPermission: vi.fn(async () => {}),
  removeGeneratedUiScreenshotSections: vi.fn(),
}));
vi.mock('../pendingExportState', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../pendingExportState')>()),
  exportPendingConversation: written,
}));

const { createExportRunner } = await import('../exportRun');
const screenshots = await import('../generatedUiScreenshots');

describe('createExportRunner', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.body.className = '';
  });

  it('exports the selected messages and reports what the finished file left out', async () => {
    const found = vi.spyOn(nativeHealthReporter, 'reportFound');
    const result = { success: true, omittedImageCount: 2 };
    written.mockResolvedValue(result);
    const release = vi.fn();
    const collector = fakeCollector(renderMessages());
    const read = vi.spyOn(collector, 'collectSelectionMessages');
    const prepareConversation = vi.fn(async () => preparedSession(collector, release));
    const site = fakeSite(collector);
    const runner = createExportRunner({
      ...site,
      turns: { ...site.turns, prepare: prepareConversation },
    });
    const prepare = vi.fn(async () => {});

    const running = runner.run(
      { format: ExportFormat.PDF, fontSize: 14 },
      { dict, lang: 'en' },
      prepare,
    );
    await waitForSelection();
    expect(read).toHaveBeenCalledTimes(1);
    document.body.append(document.createElement('div'));
    await until(() => read.mock.calls.length > 1);
    // A whole-thread read starts with everything selected.
    await until(
      () =>
        document.querySelector<HTMLElement>('[data-gv-export-action="selectAll"]')?.dataset
          .checked === 'true',
    );
    clickBarAction('export');
    await settle(running);

    expect(prepare).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(prepareConversation).toHaveBeenCalledWith({
      signal: expect.any(AbortSignal),
      expectedUrl: location.href,
    });
    expect(release).toHaveBeenCalledTimes(1);
    expect(found).toHaveBeenCalledWith('export');
    const [state, turns, metadata, includeImageSource] = written.mock.calls[0];
    expect(state).toMatchObject({ format: ExportFormat.PDF, fontSize: 14 });
    expect(turns.map((turn: ChatTurn) => turn.user)).toEqual(['turn 1:u', 'turn 1:a']);
    expect(metadata).toMatchObject({ title: 'A conversation', platform: 'Test Chat', count: 2 });
    expect(includeImageSource).toBe(true);

    expect(toastDriver.all()).toMatchObject([
      { message: '2 images stayed as links', tone: 'warning' },
    ]);
    expect(selectionBar()).toBeNull();
  });

  it('a failing build reports the error without writing a file', async () => {
    const site = fakeSite(fakeCollector(renderMessages()));
    const runner = createExportRunner({
      ...site,
      turns: {
        ...site.turns,
        build: async () => {
          throw new Error('Build unavailable');
        },
      },
    });
    const running = runner.run({ format: ExportFormat.JSON }, { dict, lang: 'en' });
    await waitForSelection();
    expect(written).not.toHaveBeenCalled();
    clickBarAction('selectAll');
    clickBarAction('export');
    await settle(running);
    expect(selectionBar()).toBeNull();
    expect(written).not.toHaveBeenCalled();
    expect(toastDriver.all()).toMatchObject([
      { message: 'Export failed: Build unavailable', tone: 'error' },
    ]);
  });

  it('shows the export error instead of reporting success', async () => {
    written.mockResolvedValue({
      success: false,
      error: 'boom',
      omittedImageCount: 2,
    });
    const runner = createExportRunner(fakeSite(fakeCollector(renderMessages())));

    const running = runner.run({ format: ExportFormat.JSON }, { dict, lang: 'en' });
    await waitForSelection();
    clickBarAction('selectAll');
    clickBarAction('export');
    await settle(running);

    expect(toastDriver.all()).toMatchObject([
      { message: 'Export failed: boom', tone: 'error', role: 'alert' },
    ]);
  });

  it('warns and reports missing turns with a fresh health recheck', async () => {
    const missing = vi.spyOn(nativeHealthReporter, 'reportMissing');
    const found = vi.spyOn(nativeHealthReporter, 'reportFound');
    const collector = fakeCollector([]);
    const runner = createExportRunner(fakeSite(collector));

    await settle(runner.run({ format: ExportFormat.MARKDOWN }, { dict, lang: 'en' }));

    expect(toastDriver.all()).toMatchObject([
      { message: 'Nothing to export yet', tone: 'warning' },
    ]);
    expect(found).not.toHaveBeenCalled();
    expect(missing).toHaveBeenCalledWith(
      'export',
      expect.objectContaining({ route: 'conversation' }),
    );
    const probe = missing.mock.calls[0][1];
    expect(probe.recheck()).toBe(false);
    collector.collectChatPairs = () => [
      { user: 'Loaded later', assistant: '', starred: false, turnId: '1' },
    ];
    expect(probe.recheck()).toBe(true);
    expect(selectionBar()).toBeNull();
    expect(written).not.toHaveBeenCalled();
  });

  it('tells the reader the history could not be read instead of asking them to wait', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Older history never arrives, so the crawl gives up on the whole thread (issue #1071).
    mountThreadFixture({ turns: makeTurns(8), initiallyLoaded: 3, historyDelayMs: Infinity });
    const chatgpt = createChatGptExportSite(buildChatGptAdapter(chatgptAdapter));
    // Polls run jsdom's slow getComputedStyle; 1 ms ones timed this out under load.
    const fastCrawl = { pollMs: 10, settleMs: 4, historyIdleMs: 25, historyStallMs: 150 };
    const runner = createExportRunner({
      ...chatgpt,
      turns: {
        ...chatgpt.turns,
        // The site passes crawl options through; its type names only the shared ones.
        prepare: (options) => {
          const crawl = { ...options, timing: fastCrawl };
          return chatgpt.turns.prepare!(crawl);
        },
      },
    });

    await settle(runner.run({ format: ExportFormat.MARKDOWN }, { dict, lang: 'en' }));

    expect(toastDriver.all()).toMatchObject([
      { message: 'Could not read the full history; scroll up and retry', tone: 'warning' },
    ]);
    expect(selectionBar()).toBeNull();
    expect(written).not.toHaveBeenCalled();
  });

  describe('a Markdown export with web search images', () => {
    function collectorWithSearchImages(): ConversationCollector {
      const collector = fakeCollector(renderMessages());
      collector.turnsForMessageIds = (ids) =>
        Array.from(ids).map((id) => {
          const assistantElement = document.createElement('div');
          assistantElement.innerHTML = '<div class="attachment-container search-images"></div>';
          return { user: `turn ${id}`, assistant: '', starred: false, assistantElement };
        });
      return collector;
    }

    async function exportAll(): Promise<{ running: Promise<void> }> {
      written.mockResolvedValue({ success: true });
      const runner = createExportRunner(fakeSite(collectorWithSearchImages()));
      const running = runner.run({ format: ExportFormat.MARKDOWN }, { dict, lang: 'en' });
      await waitForSelection();
      clickBarAction('selectAll');
      clickBarAction('export');
      await until(() => confirmDriver.isOpen());
      // Wrapped: an async function would otherwise wait for the run it returns.
      return { running };
    }

    it('asks whether to keep the image links and exports without them on Leave out', async () => {
      const { running } = await exportAll();

      expect(confirmDriver.message()).toBe('Keep search image links?');
      expect(confirmDriver.labels()).toEqual(['Cancel', 'Leave out', 'Include links']);
      expect(confirmDriver.focusedLabel()).toBe('Include links');
      confirmDriver.answer('Leave out');
      await settle(running);

      expect(written).toHaveBeenCalledTimes(1);
      expect(written.mock.calls[0][3]).toBe(false);
    });

    it('drops the export when the question is dismissed', async () => {
      const { running } = await exportAll();

      confirmDriver.pressEscape();
      await settle(running);

      expect(written).not.toHaveBeenCalled();
      expect(toastDriver.all()).toEqual([]);
    });

    it.each([
      ['Escape', () => confirmDriver.pressEscape()],
      ['Cancel', () => confirmDriver.answer('Cancel')],
    ])('gives focus back to the composer after %s drops the export', async (_, dismiss) => {
      const collector = collectorWithSearchImages();
      const site = fakeSite(collector);
      type Turns = ReturnType<ConversationCollector['turnsForMessageIds']>;
      const pending = Promise.withResolvers<Turns>();
      const build = () => pending.promise;
      const runner = createExportRunner({ ...site, turns: { ...site.turns, build } });
      const running = runner.run({ format: ExportFormat.MARKDOWN }, { dict, lang: 'en' });
      await waitForSelection();
      clickBarAction('selectAll');
      clickBarAction('export');
      await until(() => selectionBar() === null);
      const composer = document.createElement('textarea');
      composer.value = 'unfinished draft';
      document.body.append(composer);
      composer.focus();

      pending.resolve(collector.turnsForMessageIds(new Set(['1:u', '1:a'])));
      await until(() => confirmDriver.isOpen());
      dismiss();
      await settle(running);

      expect(written).not.toHaveBeenCalled();
      expect(composer.value).toBe('unfinished draft');
      expect(document.activeElement).toBe(composer);
    });

    it('drops the answer when the conversation changed while it was open', async () => {
      const { running } = await exportAll();
      const before = location.href;

      history.pushState({}, '', '/another-conversation');
      confirmDriver.answer('Include links');
      await settle(running);
      history.pushState({}, '', before);

      expect(written).not.toHaveBeenCalled();
      expect(toastDriver.all()).toMatchObject([{ tone: 'error' }]);
    });
  });

  it('drops a prepared export after a same-URL workspace switch', async () => {
    const root = document.documentElement;
    root.setAttribute('data-theme-user-id', 'owner');
    root.setAttribute('data-theme-account-id', 'original');
    const release = vi.fn();
    const collector = fakeCollector(renderMessages());
    const site = fakeSite(collector);
    const runner = createExportRunner({
      ...site,
      id: 'chatgpt',
      turns: { ...site.turns, prepare: async () => preparedSession(collector, release) },
    });
    try {
      const running = runner.run({ format: ExportFormat.PDF }, { dict, lang: 'en' });
      await waitForSelection();
      root.setAttribute('data-theme-account-id', 'other');
      clickBarAction('export');
      await settle(running);
      expect(release).toHaveBeenCalledTimes(1);
      expect(written).not.toHaveBeenCalled();
      expect(screenshots.ensureGeneratedUiScreenshotPermission).not.toHaveBeenCalled();
    } finally {
      runner.cancel();
      root.removeAttribute('data-theme-user-id');
      root.removeAttribute('data-theme-account-id');
    }
  });

  it('does not let a delayed permission grant take over its replacement', async () => {
    const gate = Promise.withResolvers<void>();
    const page = fakeCollector(renderMessages());
    const runner = createExportRunner(fakeSite(page));
    const request = { format: ExportFormat.JSON };
    const first = runner.run(request, { dict, lang: 'en' }, () => gate.promise);
    const second = runner.run(request, { dict, lang: 'en' });
    await waitForSelection();
    gate.resolve();
    await settle(first);
    expect(page.snapshotOpenCanvasDocs).toHaveBeenCalledTimes(1);
    expect(page.releaseCanvasDocs).not.toHaveBeenCalled();
    runner.cancel();
    await settle(second);
    expect(page.releaseCanvasDocs).toHaveBeenCalledTimes(1);
  });

  it('binds the workspace before waiting for permission', async () => {
    const root = document.documentElement;
    root.setAttribute('data-theme-user-id', 'owner');
    root.setAttribute('data-theme-account-id', 'original');
    const page = fakeCollector(renderMessages());
    const runner = createExportRunner({ ...fakeSite(page), id: 'chatgpt' });
    try {
      const running = runner.run({ format: ExportFormat.JSON }, { dict, lang: 'en' }, async () => {
        root.setAttribute('data-theme-account-id', 'other');
      });
      await settle(running);
      expect(page.snapshotOpenCanvasDocs).not.toHaveBeenCalled();
      expect(selectionBar()).toBeNull();
    } finally {
      runner.cancel();
      root.removeAttribute('data-theme-user-id');
      root.removeAttribute('data-theme-account-id');
    }
  });

  it('second Export click during the permission wait does not start a second export', async () => {
    written.mockResolvedValue({ success: true });
    const grant = Promise.withResolvers<void>();
    vi.mocked(screenshots.ensureGeneratedUiScreenshotPermission).mockReturnValueOnce(grant.promise);
    const runner = createExportRunner(fakeSite(fakeCollector(renderMessages())));

    const running = runner.run({ format: ExportFormat.JSON }, { dict, lang: 'en' });
    await waitForSelection();
    clickBarAction('selectAll');
    clickBarAction('export');
    await vi.advanceTimersByTimeAsync(50);
    clickBarAction('export');
    await vi.advanceTimersByTimeAsync(50);
    expect(selectionBar()).not.toBeNull();
    expect(screenshots.removeGeneratedUiScreenshotSections).not.toHaveBeenCalled();

    grant.resolve();
    await settle(running);

    expect(written).toHaveBeenCalledTimes(1);
    expect(written.mock.calls[0][1]).toHaveLength(2);
    expect(toastDriver.all().filter((toast) => toast.tone === 'error')).toEqual([]);
  });

  it('cancel dismisses the selection and ends the run without exporting', async () => {
    const runner = createExportRunner(fakeSite(fakeCollector(renderMessages())));

    const running = runner.run({ format: ExportFormat.JSON }, { dict, lang: 'en' });
    await waitForSelection();
    runner.cancel();
    await settle(running);

    expect(selectionBar()).toBeNull();
    expect(document.querySelector('.gv-export-msg-selector')).toBeNull();
    expect(written).not.toHaveBeenCalled();
  });

  it('waits for the source preparation and keeps its resources until selection is cancelled', async () => {
    const collector = fakeCollector([]);
    const release = vi.fn();
    const ready = Promise.withResolvers<ExportTurnSession>();
    const site = fakeSite(collector);
    const prepare = () => ready.promise;
    const runner = createExportRunner({ ...site, turns: { ...site.turns, prepare } });

    const running = runner.run({ format: ExportFormat.JSON }, { dict, lang: 'en' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(selectionBar()).toBeNull();
    collector.collectSelectionMessages = () => renderMessages();
    ready.resolve(preparedSession(collector, release));
    await waitForSelection();
    expect(release).not.toHaveBeenCalled();

    runner.cancel();
    await settle(running);
    expect(release).toHaveBeenCalledTimes(1);
    expect(selectionBar()).toBeNull();
    expect(written).not.toHaveBeenCalled();
  });

  it.each(['selecting', 'building'])('a new run replaces one still %s', async (stage) => {
    written.mockResolvedValue({ success: true });
    const page = fakeCollector(renderMessages());
    const site = fakeSite(page);
    const build = vi.fn(site.turns.build);
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof build>>>();
    const runner = createExportRunner({ ...site, turns: { ...site.turns, build } });

    const first = runner.run({ format: ExportFormat.JSON }, { dict, lang: 'en' });
    await waitForSelection();
    if (stage === 'building') {
      build.mockReturnValueOnce(pending.promise);
      clickBarAction('selectAll');
      clickBarAction('export');
      await until(() => build.mock.calls.length === 1);
    }
    const second = runner.run({ format: ExportFormat.MARKDOWN }, { dict, lang: 'en' });
    await settle(first);
    await waitForSelection();
    pending.resolve([]);
    await vi.advanceTimersByTimeAsync(100);
    expect(page.releaseCanvasDocs).toHaveBeenCalledTimes(1);
    expect(screenshots.removeGeneratedUiScreenshotSections).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('[data-gv-export-select-bar="true"]')).toHaveLength(1);

    clickBarAction('selectAll');
    clickBarAction('export');
    await settle(second);

    expect(written).toHaveBeenCalledTimes(1);
    expect(written.mock.calls[0][0]).toMatchObject({
      format: ExportFormat.MARKDOWN,
    });
  });

  it('offers the loaded turns of a very long conversation instead of stopping the export', async () => {
    const runner = createExportRunner({
      ...fakeSite(fakeCollector(renderMessages())),
      history: { userSelectors: () => ['.u'], assistantSelectors: () => ['.a'] },
    });
    sessionStorage.setItem(
      PENDING_EXPORT_SESSION_KEY,
      JSON.stringify({
        ...createPendingExportState(ExportFormat.JSON, location.href, Date.now()),
        attempt: 400,
      }),
    );

    const resuming = runner.resumePending();
    await waitForSelection();

    expect(toastDriver.all()).toMatchObject([
      { message: expect.stringContaining('only its most recent part'), tone: 'warning' },
    ]);
    runner.cancel();
    await settle(resuming);
  });

  it('stays silent when preparation is cancelled', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const runner = createExportRunner(fakeSite(fakeCollector(renderMessages())));

    await settle(
      runner.run({ format: ExportFormat.JSON }, { dict, lang: 'en' }, async () => {
        throw new DOMException('Export cancelled', 'AbortError');
      }),
    );

    expect(errorSpy).not.toHaveBeenCalled();
    expect(selectionBar()).toBeNull();
  });
});

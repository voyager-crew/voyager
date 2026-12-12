import { logger } from '@/core/services/LoggerService';
import { askConfirm } from '@/core/ui/confirm';
import { observeExport } from '@/features/conversation/health';
import { captureConversationScope } from '@/features/conversation/scope';
import { getTranslationSyncUnsafe } from '@/utils/i18n';
import type { AppLanguage } from '@/utils/language';

import type { ConversationMetadata } from '../../../features/export/types/export';
import { resolveExportErrorMessage } from '../../../features/export/ui/ExportErrorMessage';
import {
  exportingProgressText,
  hideExportProgress,
  reportFinishedExport,
  showExportAlert,
  showExportProgress,
} from '../../../features/export/ui/exportToasts';
import { cancelPendingExport, isAbortError, throwIfExportCancelled } from './exportCancellation';
import { withExportCollectingBanner } from './exportCollectingBanner';
import { noteExportTurns } from './exportHealth';
import {
  type ExportDictionaries,
  type ExportTranslate,
  createExportTranslator,
  loadExportDictionaries,
  readExportLanguage,
} from './exportLocale';
import type { ExportRunRequest } from './exportRunRequest';
import { hasExportSearchImages } from './exportSearchImages';
import {
  type ExportSelectionConfirmation,
  startExportSelectionSession,
} from './exportSelectionSession';
import type { ExportSite } from './exportSite';
import {
  captureGeneratedUiScreenshots,
  ensureGeneratedUiScreenshotPermission,
  removeGeneratedUiScreenshotSections,
} from './generatedUiScreenshots';
import {
  type PendingExportState,
  clearPendingExportState,
  createPendingExportState,
  exportPendingConversation,
  restorePendingExportState,
} from './pendingExportState';
import { type PreparedSelection, runPreparedExport } from './preparedExport';

const FINAL_EXPORT_PREPARE_DELAY_MS = 120;

export interface ExportRunLocale {
  dict: ExportDictionaries;
  lang: AppLanguage;
}

export interface ExportRunner {
  /**
   * Abort any active run, then start this one. `prepare` runs first under the
   * new operation's signal (for work that must happen before the page changes).
   * Never rejects: cancellations are silent, other errors are logged or shown in a toast.
   */
  run(
    request: ExportRunRequest,
    locale: ExportRunLocale,
    prepare?: (signal: AbortSignal) => Promise<void>,
  ): Promise<void>;
  /**
   * Continue a run interrupted by a page reload, if this page has one pending.
   * `signal` is the lifetime of the entry point that resumed it: its abort ends
   * this run only, never a newer one.
   */
  resumePending(signal?: AbortSignal): Promise<void>;
  /** Abort the active run and dismiss its selection UI. */
  cancel(): void;
}

interface ExportRead {
  readonly signal: AbortSignal;
  readonly abort: () => void;
  readonly isCurrent: () => boolean;
  readonly assertCurrent: () => void;
  readonly note: ReturnType<typeof observeExport>;
  readonly t: ExportTranslate;
}

/** A new run replaces the previous one, including any outstanding permission wait. */
export function createExportRunner(site: ExportSite): ExportRunner {
  const collector = site.page;
  let active: AbortController | null = null;

  // Cancellation, replacement and plugin disable retire the click synchronously.
  function cancel(): void {
    if (!active || active.signal.aborted) return;
    active.abort();
    if (site.history) cancelPendingExport();
  }

  async function start(
    request: ExportRunRequest | PendingExportState,
    prepare: (signal: AbortSignal) => Promise<ExportRunLocale>,
    owner?: AbortSignal,
  ): Promise<void> {
    cancel();
    const controller = new AbortController();
    active = controller;
    const { signal } = controller;
    const abort = () => controller.abort();
    const onDisable = () => {
      if (active === controller) cancel();
    };
    owner?.addEventListener('abort', onDisable, { once: true });
    const resumed = 'attempt' in request;
    let t: ExportTranslate = getTranslationSyncUnsafe;
    try {
      // Capture the page before awaiting the dialog or language. Neither may
      // hand a delayed export to a new workspace at the same URL.
      const sameConversation = captureConversationScope(site.id, document);
      const isCurrent = () => !signal.aborted && sameConversation();
      const assertCurrent = () => {
        throwIfExportCancelled(signal);
        if (!isCurrent()) throw new Error('export_conversation_changed');
      };
      const { dict, lang } = await prepare(signal);
      t = createExportTranslator(dict, lang);
      assertCurrent();
      const state = resumed
        ? request
        : createPendingExportState(request.format, location.href, Date.now(), request);
      const note = observeExport(site.id);
      note('reading');
      const read = { site, signal, abort, assertCurrent, isCurrent, t, note };
      const progress = showExportProgress(exportingProgressText(t));
      // A replacement needs the shared Canvas and screenshot slots immediately.
      // A late completion from this run must never release its replacement's slots.
      const release = () => {
        progress.hide();
        collector.releaseCanvasDocs();
        removeGeneratedUiScreenshotSections();
      };
      signal.addEventListener('abort', release, { once: true });
      try {
        if (!resumed) collector.snapshotOpenCanvasDocs();
        await runPreparedExport(state, read, (selection) =>
          performFinalExport(state, selection, read),
        );
      } catch (error) {
        note(isAbortError(error) ? 'cancelled' : 'failed');
        throw error;
      } finally {
        signal.removeEventListener('abort', release);
        if (!signal.aborted) release();
      }
    } catch (error) {
      if (signal.aborted) return;
      if (site.history) clearPendingExportState(sessionStorage);
      if (isAbortError(error)) return;
      logger.error('Failed to run export', { error: String(error) });
      showExportAlert(resolveExportErrorMessage(error, t), t);
    } finally {
      owner?.removeEventListener('abort', onDisable);
      if (active === controller) active = null;
    }
  }

  async function performFinalExport(
    state: PendingExportState,
    { reader, selectAllInitially }: PreparedSelection,
    { signal, abort, isCurrent, assertCurrent, note, t }: ExportRead,
  ): Promise<void> {
    assertCurrent();

    if (reader.interruption) {
      note(reader.interruption);
      showExportAlert(t('export_read_interrupted'), t, 'warning');
      return;
    }
    // The empty-selection warning below promises an automatic retry that a failed read never makes.
    if (reader.failure === 'history') {
      note('history-unavailable');
      showExportAlert(t('export_read_history_unavailable'), t, 'warning');
      return;
    }
    if (reader.completeness && reader.completeness !== 'complete') {
      showExportAlert(t('export_read_incomplete'), t, 'warning');
    }

    await new Promise((r) => setTimeout(r, FINAL_EXPORT_PREPARE_DELAY_MS));
    assertCurrent();
    await captureGeneratedUiScreenshots(isCurrent);

    assertCurrent();
    // Use the same DOM read for the empty check and initial checkbox binding.
    // Drop it after the first bind so later refreshes see newly mounted hosts.
    let initial: ReturnType<typeof reader.messages> | undefined = reader.messages();
    note(initial.length ? (reader.completeness ?? 'unknown') : 'empty', initial.length);
    if (!noteExportTurns(initial.length > 0, () => collector.collectChatPairs().length > 0)) {
      showExportAlert(t('export_dialog_warning'), t, 'warning');
      return;
    }
    hideExportProgress();

    const selectionUrl = location.href;
    const options = { signal, expectedUrl: selectionUrl };
    const selectionTitle = site.title();
    const showCollectingBanner = () =>
      showExportProgress({
        title: t('export_collecting_title'),
        message: t('export_collecting_desc'),
      }).hide;

    const exportSelection = async ({ takeSelection }: ExportSelectionConfirmation) => {
      let hideProgress: (() => void) | null = null;
      try {
        // The first await after the Export click: the permission needs the click's user gesture.
        assertCurrent();
        await ensureGeneratedUiScreenshotPermission();
        assertCurrent();
        const selectedIdsForExport = takeSelection();
        await captureGeneratedUiScreenshots(isCurrent);

        assertCurrent();
        const buildTurns = () => reader.build(selectedIdsForExport, options);
        const turnsForExport = site.turns.scrollsWhileBuilding
          ? await withExportCollectingBanner(showCollectingBanner, buildTurns)
          : await buildTurns();
        assertCurrent();
        if (turnsForExport.length === 0) throw new Error('export_empty_selection');

        const metadata: ConversationMetadata = {
          url: selectionUrl,
          exportedAt: new Date().toISOString(),
          count: turnsForExport.length,
          title: selectionTitle,
          platform: site.label,
        };

        let includeImageSource = true;
        if (state.format === 'markdown') {
          const hasSearchImages = turnsForExport.some((turn) =>
            hasExportSearchImages(turn, site.id),
          );
          if (hasSearchImages) {
            const sources = await askConfirm<'include' | 'exclude'>({
              message: t('export_md_include_source_confirm'),
              tone: 'neutral',
              choices: [
                {
                  id: 'exclude',
                  label: t('export_md_include_source_exclude'),
                  emphasis: 'secondary',
                },
                { id: 'include', label: t('export_md_include_source_include') },
              ],
              cancelLabel: t('pm_cancel'),
              signal,
            });
            // Cancel, Escape or an outside press drops the export rather than guess its links.
            if (sources === null) return;
            assertCurrent();
            includeImageSource = sources === 'include';
          }
        }

        hideProgress = showExportProgress(exportingProgressText(t)).hide;
        const resultPromise = exportPendingConversation(
          state,
          turnsForExport,
          metadata,
          includeImageSource,
          signal,
        );
        const minVisiblePromise = new Promise((resolve) => setTimeout(resolve, 420));
        const [result] = await Promise.all([resultPromise, minVisiblePromise]);
        throwIfExportCancelled(signal);

        note(result.success ? 'exported' : 'failed');
        if (!result.success) {
          showExportAlert(resolveExportErrorMessage(result.error, t), t);
        } else {
          reportFinishedExport(result, state.format, t);
        }
      } catch (error) {
        if (signal.aborted || isAbortError(error)) return note('cancelled');
        note('failed');
        logger.error('Failed to write export', { error: String(error) });
        showExportAlert(resolveExportErrorMessage(error, t), t);
      } finally {
        hideProgress?.();
      }
    };

    const resolveRoles = reader.roles;
    const session = startExportSelectionSession({
      t,
      signal,
      abortExport: abort,
      readMessages: () => {
        if (!initial) return reader.messages();
        const messages = initial;
        initial = undefined;
        return messages;
      },
      initialSelectedMessageId: state.initialSelectedMessageId || null,
      selectAllInitially,
      anchors: collector,
      isSameConversation: isCurrent,
      resolveRoles: resolveRoles
        ? (messageIds) => {
            assertCurrent();
            return withExportCollectingBanner(showCollectingBanner, () =>
              resolveRoles(messageIds, options),
            );
          }
        : undefined,
      onConfirm: exportSelection,
    });
    await session.done;
  }

  async function resumePending(owner?: AbortSignal): Promise<void> {
    if (owner?.aborted) return;
    try {
      const state = restorePendingExportState(sessionStorage, location.href);
      if (!state) return;
      // A history traversal can recreate this document and its sessionStorage.
      // Skip automatic clicks when Back or Forward reconstructs the old page.
      const navigation = performance.getEntriesByType?.('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      if (navigation?.type === 'back_forward') {
        clearPendingExportState(sessionStorage);
        return;
      }
      await start(
        { ...state, reloads: (state.reloads ?? 0) + 1 },
        async () => {
          const lang = await readExportLanguage();
          return { lang, dict: await loadExportDictionaries(lang) };
        },
        owner,
      );
    } catch (error) {
      logger.warn('Failed to restore pending export', { error: String(error) });
    }
  }

  return {
    run: (request, locale, prepare) =>
      start(request, async (signal) => {
        await prepare?.(signal);
        return locale;
      }),
    resumePending,
    cancel,
  };
}

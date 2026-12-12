import { showExportAlert } from '@/features/export/ui/exportToasts';

import { preloadExportHistory } from './exportHistory';
import type { ExportTranslate } from './exportLocale';
import type { ConversationPage, ExportSite, ExportTurnReader } from './exportSite';
import type { PendingExportState } from './pendingExportState';

interface Preparation {
  readonly site: ExportSite;
  readonly signal: AbortSignal;
  readonly assertCurrent: () => void;
  readonly t: ExportTranslate;
}

export interface PreparedSelection {
  readonly reader: ExportTurnReader;
  readonly selectAllInitially: boolean;
}

/** Keep an acquired thread watch alive exactly as long as its selection. */
export async function runPreparedExport(
  state: PendingExportState,
  read: Preparation,
  select: (selection: PreparedSelection) => Promise<void>,
): Promise<void> {
  const { site, signal, assertCurrent, t } = read;
  if (site.history) {
    const result = await preloadExportHistory(state, read);
    assertCurrent();
    if (result === 'partial') showExportAlert(t('export_history_partial'), t, 'warning');
  }
  const session = await site.turns.prepare?.({ signal, expectedUrl: state.url });
  try {
    assertCurrent();
    // A history preload has already positioned the page. A prepared reader
    // has its own view of the thread. Only other sites need the fallback.
    if (!session && !site.history) {
      await scrollToTopAndRender(site.page, signal);
      assertCurrent();
    }
    const reader = session ?? site.turns;
    await select({
      reader,
      selectAllInitially:
        !!(session || site.history) && (reader.completeness ?? 'complete') === 'complete',
    });
  } finally {
    session?.release();
  }
}

/** Let a virtual list render after scrolling. Both timers belong to this wait. */
async function scrollToTopAndRender(page: ConversationPage, signal: AbortSignal): Promise<void> {
  page.topUserElement()?.scrollIntoView({ behavior: 'auto', block: 'start' });
  await new Promise<void>((resolve) => {
    const observer = new MutationObserver(() => {
      clearTimeout(idle);
      idle = setTimeout(done, 400);
    });
    function done() {
      observer.disconnect();
      clearTimeout(idle);
      clearTimeout(deadline);
      signal.removeEventListener('abort', done);
      resolve();
    }
    observer.observe(document.body, { childList: true, subtree: true });
    const deadline = setTimeout(done, 3000);
    let idle = setTimeout(done, 400);
    if (signal.aborted) done();
    else signal.addEventListener('abort', done, { once: true });
  });
}

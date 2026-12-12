import { geminiAccountMutation } from '@/core/gemini/conversationIdentity';
import { publishHistorySession } from '@/core/gemini/historyReadiness';
import { watchRouteChanges } from '@/core/runtime/routeWatcher';

import type { StopNativeFeature } from '../featureLifecycle';
import { historyTimestampStore } from './historyTimestamps';

export { whenHistoryTimestampsReady } from '@/core/gemini/historyReadiness';
export { subscribeHistoryTimestamps } from './historyTimestamps';

let stopWatch: (() => void) | undefined;

/**
 * The page's only owner of `historyTimestampStore.start()` and `stop()`.
 *
 * Folders, highlights, fork and export resolve aliases through the store whether or not a
 * timeline runs, so its lifetime is the page's, not any feature's. Consumers wait with
 * `whenHistoryTimestampsReady` and subscribe; none of them starts or stops the store.
 */
export function startHistoryTimestampPageService(): StopNativeFeature {
  stopWatch?.();
  // A switch on the same /u/N slot can replace the account control without
  // changing the URL. Ignore message text and ordinary streamed child changes.
  const refresh = () => {
    void historyTimestampStore.refreshAccount();
  };
  const accountObserver = new MutationObserver((records) => {
    if (records.some(geminiAccountMutation)) refresh();
  });
  accountObserver.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributeOldValue: true,
    attributeFilter: ['data-email', 'aria-label'],
  });
  const stopRoute = watchRouteChanges(refresh);
  void historyTimestampStore.start();
  const retire = publishHistorySession({
    // A capture can switch the store before either watcher runs.
    get ready() {
      return historyTimestampStore.ready;
    },
  });
  const disconnect = () => {
    accountObserver.disconnect();
    stopRoute();
    retire();
  };
  stopWatch = disconnect;
  return () => {
    if (stopWatch !== disconnect) return;
    disconnect();
    stopWatch = undefined;
    historyTimestampStore.stop();
  };
}

import { CleanupPositions } from '@/core/types/cleanupPositions';
import type { CleanupManager } from '@/core/utils/cleanupManager';

// Only the synchronous teardown of a departing document may hand work to a reload.
// A cached page, a plugin toggle and a content-script replacement stay in this document.
export let isPageUnloading = false;

export function registerPageLifecycle(manager: CleanupManager, lifetime: AbortController): void {
  const onPageHide = (event: PageTransitionEvent) => {
    if (event.persisted) return;
    isPageUnloading = true;
    try {
      lifetime.abort();
      manager.executeCleanups();
    } finally {
      isPageUnloading = false;
    }
  };
  window.addEventListener('pagehide', onPageHide);
  manager.registerCleanupFunction(
    () => window.removeEventListener('pagehide', onPageHide),
    CleanupPositions.RemovePageHideListener,
  );

  const onPing = (
    message: unknown,
    _sender: chrome.runtime.MessageSender,
    reply: (response: unknown) => void,
  ) => {
    if ((message as { type?: unknown } | null)?.type === 'gv.content.ping') reply({ ok: true });
  };
  chrome.runtime.onMessage.addListener(onPing);
  manager.registerCleanupFunction(
    () => chrome.runtime.onMessage.removeListener(onPing),
    CleanupPositions.RemovePingMessageListener,
  );
}

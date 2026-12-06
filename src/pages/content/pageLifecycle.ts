import { CleanupPositions } from '@/core/types/cleanupPositions';
import type { CleanupManager } from '@/core/utils/cleanupManager';

export function registerPageLifecycle(manager: CleanupManager, lifetime: AbortController): void {
  const onPageHide = (event: PageTransitionEvent) => {
    if (event.persisted) return;
    lifetime.abort();
    manager.executeCleanups();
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

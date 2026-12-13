import { StorageKeys } from '@/core/types/common';
import { getVoyagerBuildTarget, isFirefox } from '@/core/utils/browser';
import { PACKAGED_MATCHES } from '@/features/plugins/sites/hostPolicy';

const RESPONSE_COMPLETE_OBSERVER_SCRIPT_ID = 'gv-response-complete-observer';

// Completion observation also serves Business, so it covers every packaged host.
const GEMINI_RESPONSE_COMPLETE_OBSERVER_MATCHES = [...PACKAGED_MATCHES];

async function unregister(id: string): Promise<void> {
  try {
    await chrome.scripting?.unregisterContentScripts?.({ ids: [id] });
  } catch {
    // The browser rejects an ID that was never registered or is already gone.
  }
}

// Older builds persisted this registration across browser sessions.
export function removeRetiredFetchInterceptor(): Promise<void> {
  return unregister('gv-fetch-interceptor');
}

export async function syncResponseCompleteObserverRegistration(): Promise<void> {
  if (!chrome.scripting?.registerContentScripts) return;

  await unregister(RESPONSE_COMPLETE_OBSERVER_SCRIPT_ID);

  // Firefox supports the MAIN world for registered content scripts only in
  // newer versions than this extension's Firefox minimum. Safari already has
  // this observer as a manifest MAIN-world script so page CSP cannot block it.
  if (isFirefox() || getVoyagerBuildTarget() === 'safari') return;

  const setting = await chrome.storage.sync.get({
    [StorageKeys.RESPONSE_COMPLETE_NOTIFICATION_ENABLED]: false,
  });
  if (setting[StorageKeys.RESPONSE_COMPLETE_NOTIFICATION_ENABLED] !== true) return;

  try {
    await chrome.scripting.registerContentScripts([
      {
        id: RESPONSE_COMPLETE_OBSERVER_SCRIPT_ID,
        js: ['response-complete-observer.js'],
        matches: GEMINI_RESPONSE_COMPLETE_OBSERVER_MATCHES,
        world: 'MAIN',
        runAt: 'document_start',
        persistAcrossSessions: true,
      },
    ]);
  } catch (error) {
    console.error('[Background] Failed to register response complete observer:', error);
  }
}

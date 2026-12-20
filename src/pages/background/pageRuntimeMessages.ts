import {
  type AccountPlatform,
  accountIsolationService,
  detectAccountPlatformFromUrl,
} from '@/core/services/AccountIsolationService';
import { isContextSyncUrl } from '@/core/services/contextSyncEndpoint';
import { FORM_FACTOR_MESSAGE, formFactorResponse } from '@/core/utils/formFactor';
import { GEMINI_CONTEXT_SYNC_MANIFEST } from '@/features/plugins/builtin/geminiContextSyncManifest';
import { matchesAnyPattern } from '@/features/plugins/sites/matchPattern';
import { LIBRARY_OPEN_MESSAGE, LIBRARY_PAGE_PATH } from '@/features/savedLibrary/openLibraryPage';

import { getSenderPageUrl } from './runtimeMessageRouting';

async function openSettingsPageFallback(sourceTabId?: number): Promise<void> {
  if (typeof sourceTabId === 'number') {
    const url = chrome.runtime.getURL(`src/pages/options/index.html?sourceTabId=${sourceTabId}`);
    await chrome.tabs.create({ url });
    return;
  }

  if (chrome.runtime.openOptionsPage) {
    await chrome.runtime.openOptionsPage();
    return;
  }
  await chrome.tabs.create({ url: chrome.runtime.getURL('src/pages/options/index.html') });
}

export function handlePageRuntimeMessage(
  message: { type: string; payload?: unknown; url?: unknown; data?: unknown; timeout?: unknown },
  sender: chrome.runtime.MessageSender,
): Promise<unknown> | null {
  if (
    ![
      LIBRARY_OPEN_MESSAGE,
      FORM_FACTOR_MESSAGE,
      'gv.account.resolve',
      'gv.openPopup',
      'gv.syncToIDE',
      'gv.checkSyncStatus',
    ].includes(message.type)
  )
    return null;
  // Content scripts have no getPlatformInfo; they ask here (`core/utils/formFactor.ts`).
  if (message.type === FORM_FACTOR_MESSAGE) return formFactorResponse();
  return (async () => {
    if (message.type === LIBRARY_OPEN_MESSAGE) {
      await chrome.tabs.create({ url: chrome.runtime.getURL(LIBRARY_PAGE_PATH) });
      return { ok: true };
    }

    if (message?.type === 'gv.account.resolve') {
      const payload = message.payload as {
        pageUrl?: string;
        routeUserId?: string | null;
        email?: string | null;
        platform?: AccountPlatform;
        persist?: unknown;
      };
      const resolvedPlatform =
        payload?.platform ??
        detectAccountPlatformFromUrl(payload?.pageUrl ?? sender.tab?.url ?? null);
      const hints = {
        pageUrl: payload?.pageUrl ?? sender.tab?.url ?? null,
        routeUserId: payload?.routeUserId ?? null,
        email: payload?.email ?? null,
      };
      const scope =
        payload?.persist === false
          ? await accountIsolationService.resolveAccountScope(hints, false)
          : await accountIsolationService.resolveAccountScope(hints);
      return {
        ok: true,
        scope,
        enabled: await accountIsolationService.isIsolationEnabled({
          platform: resolvedPlatform,
          pageUrl: payload?.pageUrl ?? sender.tab?.url ?? null,
        }),
      };
    }

    // Handle popup opening request
    if (message && message.type === 'gv.openPopup') {
      try {
        await chrome.action.openPopup();
        return { ok: true };
      } catch (e) {
        console.warn('[GV] Failed to open popup programmatically:', e);
        try {
          await openSettingsPageFallback(sender.tab?.id);
          return { ok: true, fallback: 'options' };
        } catch (fallbackError) {
          return {
            ok: false,
            error: fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
          };
        }
      }
    }

    const url = message.url;
    const page = getSenderPageUrl(sender);
    if (
      sender.id !== chrome.runtime.id ||
      (sender.frameId !== undefined && sender.frameId !== 0) ||
      !page ||
      !matchesAnyPattern(page, GEMINI_CONTEXT_SYNC_MANIFEST.matches) ||
      // The tab URL wins in `page`; the sending frame itself must be Gemini too.
      (sender.url !== undefined &&
        !matchesAnyPattern(sender.url, GEMINI_CONTEXT_SYNC_MANIFEST.matches)) ||
      !isContextSyncUrl(url)
    )
      return { ok: false, error: 'Invalid CoBridge request' };

    const probe = message.type === 'gv.checkSyncStatus';
    if (!probe && !Array.isArray(message.data))
      return { ok: false, error: 'Invalid CoBridge data' };
    const controller = new AbortController();
    const timeout = probe ? Math.min(2000, Math.max(1, Number(message.timeout) || 200)) : 15000;
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {
        method: probe ? 'GET' : 'POST',
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
        ...(!probe
          ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message.data) }
          : {}),
      });
      if (probe) return { ok: response.ok };
      if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
      return { ok: true, data: await response.json() };
    } catch {
      return probe ? { ok: false } : { ok: false, error: 'CoBridge is unavailable' };
    } finally {
      clearTimeout(timer);
    }
  })();
}

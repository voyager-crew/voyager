import { isPageUnloading } from '../pageLifecycle';

export const PENDING_EXPORT_SESSION_KEY = 'gv_export_pending';

/** Also used before the lazy export module has loaded. */
export function cancelPendingExport(): void {
  if (!isPageUnloading) sessionStorage.removeItem(PENDING_EXPORT_SESSION_KEY);
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export function throwIfExportCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
}

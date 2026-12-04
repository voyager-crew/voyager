import type { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { startMessageTimestampPageService } from './messageTimestampPageService';
import { startTimestampDiagnostics } from './timestampDiagnostics';

/**
 * Collection has one activation lifetime, with existing abort/revision guards
 * for hydration and route settling. PluginScope suffices;
 * there is no staged workflow for startMachine to own.
 */
export function activateGeminiMessageTimestamps(scope: PluginScope): void {
  if (scope.isDisposed) return;
  const stop = scope.effect(startMessageTimestampPageService, 'message-timestamps');
  // Evidence for the site check report only (#1113); it reads, never changes, the labels.
  scope.effect(startTimestampDiagnostics, 'message-timestamps-diagnostics');
  // Abort removes labels before the scope's asynchronous disposal ledger drains.
  scope.on(scope.signal, 'abort', () => void stop(), { once: true });
}

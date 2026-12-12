import {
  registerSiteCheckDiagnostics,
  type DiagnosticContribution,
} from '@/core/services/siteCheckDiagnostics';
import type { OpName } from '@/features/bridge/protocol';
import type { BridgeOpOutcome } from '@/features/bridge/runtimeMessages';

import { conversationAccount, captureConversationScope } from './scope';

/** Providers never retain a message, a request/result object, or a reference to a running feature. */
function observation(name: string, siteId: string, doc: Document) {
  const isCurrent = captureConversationScope(siteId, doc);
  let last: DiagnosticContribution | null = null;
  const stop = registerSiteCheckDiagnostics(name, () => {
    if (!isCurrent()) {
      stop();
      return null;
    }
    return last;
  });
  return (value: DiagnosticContribution) => {
    last = value;
  };
}

export function observeTimeline(siteId: string, signal: AbortSignal, doc = document) {
  const route = doc.location.href.split('#')[0];
  let account = conversationAccount(siteId, doc);
  let latest: DiagnosticContribution | null = null;
  // Check account evidence on demand, outside the streaming refresh loop. Anonymous
  // counts survive first hydration. Changing or losing a known owner discards them.
  const stop = registerSiteCheckDiagnostics('timeline', () => {
    if (doc.location.href.split('#')[0] !== route) {
      stop();
      return null;
    }
    const current = conversationAccount(siteId, doc);
    if (account !== null && account !== current) latest = null;
    account = current;
    return latest;
  });
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
  return (mounted: number, markers: number, virtualized: boolean) => {
    latest = {
      rows: [
        { key: 'mounted', value: mounted },
        { key: 'markers', value: markers },
        { key: 'virtualized', value: virtualized },
      ],
    };
  };
}

type ExportRead =
  | 'reading'
  | 'history-unavailable'
  | 'empty'
  | 'generating'
  | 'route'
  | 'complete'
  | 'partial'
  | 'unknown'
  | 'failed'
  | 'cancelled'
  | 'exported';

export function observeExport(siteId: string, doc = document) {
  const update = observation('export', siteId, doc);
  let messages = 0;
  return (state: ExportRead, count = messages) => {
    messages = count;
    update({
      warning: state === 'failed' || state === 'history-unavailable' ? 'export-failure' : undefined,
      rows: [
        { key: 'stage', value: state },
        { key: 'messages', value: messages },
      ],
    });
  };
}

export function observeBridge(siteId: string | undefined, op: OpName, doc = document) {
  if (!siteId) return () => {};
  const update = observation('bridge', siteId, doc);
  const operation = { key: 'operation', value: op };
  update({ rows: [operation, { key: 'result', value: 'running' }] });
  return (outcome: BridgeOpOutcome) => {
    const result = outcome.ok ? 'ok' : outcome.error.code;
    // User cancellation, a busy composer and permission prompts are not broken page reads.
    const failed =
      result === 'selector-missing' ||
      result === 'menu-not-found' ||
      result === 'unverified' ||
      result === 'send-unverified';
    update({
      warning: failed ? 'bridge-failure' : undefined,
      rows: [operation, { key: 'result', value: result }],
    });
  };
}

/** Shared admission to the active page's account-scoped history cache. */
interface HistorySession {
  ready: Promise<void>;
}

let current: HistorySession | null = null;
let retired = false;

export function publishHistorySession(session: HistorySession): () => void {
  current = session;
  retired = false;
  return () => {
    if (current !== session) return;
    current = null;
    retired = true;
  };
}

export function historySessionRetired(): boolean {
  return retired;
}

/**
 * Resolves `true` once the durable identity cache is hydrated, so the first lookup already
 * knows saved aliases. Legacy consumers may run without a page service; public shared-data
 * consumers require it with `requirePageService`. Resolves `false`
 * when the page retired or `signal` aborted first: the caller must not attach anything then.
 */
export function whenHistoryTimestampsReady(
  signal?: AbortSignal,
  options: { readonly requirePageService?: boolean } = {},
): Promise<boolean> {
  if (signal?.aborted || retired) return Promise.resolve(false);
  const session = current;
  if (!session) return Promise.resolve(options.requirePageService !== true);
  return new Promise((resolve) => {
    const finish = (ready: boolean) => {
      signal?.removeEventListener('abort', onAbort);
      resolve(ready);
    };
    const onAbort = () => finish(false);
    signal?.addEventListener('abort', onAbort, { once: true });
    const waitFor = (pending: Promise<void>): void => {
      const settle = () => {
        if (current !== session || signal?.aborted) return finish(false);
        // A route or account change can replace hydration while a consumer waits.
        if (pending !== session.ready) return waitFor(session.ready);
        finish(true);
      };
      void pending.then(settle, settle);
    };
    waitFor(session.ready);
  });
}

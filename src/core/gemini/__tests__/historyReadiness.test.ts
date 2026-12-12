import { expect, it, vi } from 'vitest';

import { publishHistorySession, whenHistoryTimestampsReady } from '../historyReadiness';

it('a service refresh cannot admit a reader using the previous account hydration', async () => {
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const session = { ready: first.promise };
  const stop = publishHistorySession(session);
  const hydrated = vi.fn();
  try {
    const done = whenHistoryTimestampsReady().then(hydrated);
    session.ready = second.promise;
    first.resolve();
    await first.promise;
    await Promise.resolve();
    expect(hydrated).not.toHaveBeenCalled();
    second.resolve();
    await done;
    expect(hydrated).toHaveBeenCalledExactlyOnceWith(true);
  } finally {
    stop();
  }
});

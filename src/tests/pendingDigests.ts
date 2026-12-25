import { vi } from 'vitest';

/**
 * SHA-256 runs on Node's thread pool, so on a busy machine it can outlast any fixed number of
 * event-loop turns. Spies on `crypto.subtle.digest` until the mocks are restored, and returns a
 * `settle` that repeats `turns` until no digest is left in flight.
 */
export function trackDigests(): (turns: () => Promise<void>) => Promise<void> {
  const pending = new Set<Promise<ArrayBuffer>>();
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, 'digest').mockImplementation((algorithm, data) => {
    const result = digest(algorithm, data);
    pending.add(result);
    const done = () => void pending.delete(result);
    result.then(done, done);
    return result;
  });
  return async (turns) => {
    await turns();
    while (pending.size > 0) {
      await Promise.allSettled(pending);
      await turns();
    }
  };
}

/**
 * Resolve with the first element matching any selector, waiting for DOM
 * mutations until `timeoutMs` (0 = no timeout). Resolves `null` on timeout or
 * when `signal` aborts, and never rejects; the observer and timer are always
 * released once settled.
 */
export function waitForAnyElement(
  selectors: string[] | (() => string[]),
  timeoutMs: number = 10000,
  signal?: AbortSignal,
): Promise<Element | null> {
  return waitForDomValue(
    () => {
      const current = typeof selectors === 'function' ? selectors() : selectors;
      for (const selector of current) {
        const element = document.querySelector(selector);
        if (element) return element;
      }
      return null;
    },
    timeoutMs,
    signal,
  );
}

export function waitForDomValue<T>(
  find: () => T | null,
  timeoutMs: number,
  signal?: AbortSignal,
  watch?: { attributes: string[]; relevant: (record: MutationRecord) => boolean },
): Promise<T | null> {
  return new Promise((resolve) => {
    const present = find();
    if (present !== null || signal?.aborted) return resolve(present);

    let timer: ReturnType<typeof setTimeout> | null = null;
    const settle = (value: T | null) => {
      try {
        obs.disconnect();
      } catch {}
      if (timer !== null) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(value);
    };
    const onAbort = () => settle(null);
    const obs = new MutationObserver((records) => {
      if (watch && !records.some(watch.relevant)) return;
      const found = find();
      if (found !== null) settle(found);
    });

    try {
      obs.observe(document.body ?? document.documentElement, {
        childList: true,
        subtree: true,
        attributeFilter: watch?.attributes,
      });
    } catch {}
    signal?.addEventListener('abort', onAbort, { once: true });
    if (timeoutMs > 0) timer = setTimeout(() => settle(null), timeoutMs);
  });
}

/** Single-selector form of {@link waitForAnyElement} with a 6 s default. */
export function waitForElement(
  selector: string,
  timeoutMs: number = 6000,
  signal?: AbortSignal,
): Promise<Element | null> {
  return waitForAnyElement([selector], timeoutMs, signal);
}

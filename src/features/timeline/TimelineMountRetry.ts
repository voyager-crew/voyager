/** Retry an empty transcript for a bounded time. The mutation observer stays active afterwards. */
export class TimelineMountRetry {
  private timer: number | null = null;
  private attempts = 0;

  get waiting(): boolean {
    return this.attempts > 0;
  }

  schedule(retry: () => void): void {
    if (this.timer !== null || this.attempts >= 45) return;
    this.attempts++;
    // Poll at 200 ms for 30 attempts, then double the interval up to two seconds.
    const delay = this.attempts > 30 ? Math.min(2000, 200 * 2 ** (this.attempts - 30)) : 200;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      retry();
    }, delay);
  }

  reset(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.attempts = 0;
  }
}

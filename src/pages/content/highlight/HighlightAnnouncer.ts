import { createToaster } from '@/core/ui/toast/toaster';
import type { Toaster } from '@/core/ui/toast/types';

const FAILURE_TOAST_MS = 8000;

/** Tells the user how a highlight action ended: to screen readers, and failures as a toast. */
export class HighlightAnnouncer {
  private readonly toaster: Toaster | null;
  private liveRegion: HTMLElement | null = null;
  private timer: number | null = null;
  private destroyed = false;

  constructor(showsFailures: boolean) {
    this.toaster = showsFailures ? createToaster() : null;
  }

  /** Mount the live region ahead of its first message, so screen readers already follow it. */
  mount(): void {
    if (this.destroyed || this.liveRegion?.isConnected) return;
    const live = document.createElement('div');
    live.className = 'gv-highlight-live';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    document.body.appendChild(live);
    this.liveRegion = live;
  }

  /** Tell the user nothing was saved, visibly where the site has a toast for it. */
  announceFailure(message: string): void {
    if (this.destroyed) return;
    if (!this.toaster) return this.announce(message);
    this.toaster.show({
      message,
      tone: 'error',
      durationMs: FAILURE_TOAST_MS,
      channel: 'highlight',
    });
  }

  announce(message: string): void {
    // A late result after stop must not put a live region back on the page.
    if (this.destroyed) return;
    this.mount();
    if (!this.liveRegion) return;
    this.liveRegion.textContent = '';
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      if (this.liveRegion) this.liveRegion.textContent = message;
    }, 0);
  }

  destroy(): void {
    this.destroyed = true;
    this.toaster?.destroy();
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.liveRegion?.remove();
    this.liveRegion = null;
  }
}

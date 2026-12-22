import { whenHistoryTimestampsReady } from '@/core/gemini/historyReadiness';
import { GEMINI_REACT_EXCHANGE_OWNER } from '@/core/gemini/turnOwners';
import { extractConversationIdFromUrl } from '@/core/utils/conversationIdentity';
import type { TimelineMarker } from '@/features/timeline/types';

import { getLegacyTurnIndex, readReactTurnKey } from '../fork/turnId';
import { historyTimestampStore, subscribeHistoryTimestamps } from '../timestamp/historyTimestamps';
import {
  formatMessageTimestamp,
  whenMessageTimestampsReady,
} from '../timestamp/messageTimestampPageService';

interface TimelineTimestampsContext {
  getMarkers(): readonly TimelineMarker[];
  getTurnText(element: HTMLElement): string;
  getTurnAliases(turnId: string): readonly string[];
  onIdentityChange(): void;
}

/** Read-only rail facade; the page timestamp service owns collection, settings, cache and labels. */
export class TimelineTimestamps {
  readonly url = location.href;
  private readonly nativeConversationId = extractConversationIdFromUrl(this.url);
  private readonly lifetime = new AbortController();
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly context: TimelineTimestampsContext) {}

  async init(): Promise<void> {
    const signal = this.lifetime.signal;
    const ready = await whenHistoryTimestampsReady(signal);
    if (!ready || signal.aborted) return;
    const changed = () => {
      if (!signal.aborted && this.url.split('#')[0] === location.href.split('#')[0])
        this.context.onIdentityChange();
    };
    const stopAccount = historyTimestampStore.onAccountChange(() => {
      const ready = historyTimestampStore.ready;
      void ready.then(() => {
        if (ready === historyTimestampStore.ready) changed();
      });
    });
    signal.addEventListener('abort', stopAccount, { once: true });
    this.unsubscribe = subscribeHistoryTimestamps((cids) => {
      if (!this.nativeConversationId || !cids.includes(`c_${this.nativeConversationId}`)) return;
      // Alias-dependent stars must refresh even while message time display is switched off.
      changed();
    });
    await whenMessageTimestampsReady(signal);
  }

  update(): void {}

  formatTooltipTimestamp(id: string): string | null {
    if (this.lifetime.signal.aborted || this.url.split('#')[0] !== location.href.split('#')[0])
      return null;
    const marker = this.context.getMarkers().find((item) => item.id === id);
    // A React rail id is positional until the reply has a response id. Labels and history ask the
    // paired reply, which can also carry the `rt-` form.
    const key = marker?.element.closest(GEMINI_REACT_EXCHANGE_OWNER)
      ? readReactTurnKey(marker.element)
      : id;
    if (!key || getLegacyTurnIndex(key) !== null) return null;
    return formatMessageTimestamp(
      this.url,
      key,
      marker ? this.context.getTurnAliases(key) : [key],
      marker ? this.context.getTurnText(marker.element) : '',
    );
  }

  destroy(): void {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}

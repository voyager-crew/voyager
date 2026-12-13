import { findOwnedGeminiMainInputs } from '@/core/gemini/composer/ownedInput';
import { isGeminiConversationRoute } from '@/core/gemini/conversationRoute';
import { getBundledGeminiSelectorView } from '@/core/gemini/selectors';
import { GEMINI_REACT_EXCHANGE_OWNER, GEMINI_REACT_USER_TURN_HOST } from '@/core/gemini/turnOwners';
import {
  findClosestSendActionButton,
  isSendKeyboardEvent,
} from '@/core/services/composer/sendButton';
import type { EffectiveSendKey } from '@/core/services/composer/sendKeys/sendKeyCoordinator';
import { extractConversationIdFromUrl } from '@/core/utils/conversationIdentity';
import { hashString53 } from '@/core/utils/hash';
import type { TimelineMarker } from '@/features/timeline/types';

import { followGeminiSendKey } from '../sendBehavior/followSendKey';
import { timestampAccountSuffix } from './messageTimestampIdentity';

const fingerprint = (text: string) => hashString53(text.replace(/\s+/g, ' ').trim());

/** A first send can straddle both the draft route and the history baseline.
 * Keep only a short-lived fingerprint until a fresh, keyed prompt confirms it. */
export class ReactSendTime {
  private readonly lifetime = new AbortController();
  private sendKey: EffectiveSendKey = 'host';
  private readonly keys = followGeminiSendKey((key) => {
    this.sendKey = key;
  });
  private timer: number | null = null;
  private pending: {
    at: number;
    url: string;
    account: string;
    input: WeakRef<HTMLElement>;
    previous: WeakRef<Element> | null;
    fingerprint: string;
  } | null = null;

  constructor() {
    const options = { capture: true, signal: this.lifetime.signal };
    window.addEventListener('popstate', () => this.clear(), options);
    document.addEventListener('submit', (event) => this.capture(event.target), options);
    document.addEventListener(
      'keydown',
      (event) => {
        if (!event.repeat && !event.defaultPrevented && isSendKeyboardEvent(event, this.sendKey))
          this.capture(event.target, true);
      },
      options,
    );
    document.addEventListener(
      'click',
      (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (this.pending && target.closest('a[href]')) this.clear();
        const button = target.closest('form') && findClosestSendActionButton(target);
        if (button) this.capture(button);
      },
      options,
    );
  }

  private capture(target: EventTarget | null, keyboard = false): void {
    if (!(target instanceof Element)) return;
    const form = target.closest('form');
    if (!form?.closest('[data-chat-composer-dock]') || !isGeminiConversationRoute(location.href))
      return;
    const candidates = getBundledGeminiSelectorView().profiles['composer.candidates'].join(',');
    const inputs = findOwnedGeminiMainInputs(document).filter(
      (el) => el.dataset.lexicalEditor === 'true' && el.matches(candidates),
    );
    const [input] = inputs;
    if (inputs.length !== 1 || !form.contains(input) || (keyboard && !input.contains(target)))
      return;
    const text = input.textContent?.trim();
    if (!text) return;
    const prompts = document.querySelectorAll(
      `${GEMINI_REACT_EXCHANGE_OWNER} ${GEMINI_REACT_USER_TURN_HOST}`,
    );
    const previous = prompts[prompts.length - 1];
    this.clear();
    this.pending = {
      at: Date.now(),
      url: location.href.split('#')[0],
      account: timestampAccountSuffix(),
      input: new WeakRef(input),
      previous: previous ? new WeakRef(previous) : null,
      fingerprint: fingerprint(text),
    };
    this.timer = window.setTimeout(() => this.clear(), 30_000);
  }

  navigate(url: string): void {
    const send = this.pending;
    if (!send || send.url === url) return;
    // Only the first address assigned to this draft may inherit its send.
    const draft = new URL(send.url);
    const next = new URL(url);
    if (
      !send.previous &&
      !extractConversationIdFromUrl(send.url) &&
      extractConversationIdFromUrl(url) &&
      next.origin === draft.origin &&
      next.pathname.replace(/\/[^/]+\/?$/, '') === draft.pathname.replace(/\/$/, '')
    ) {
      send.url = url;
    } else this.clear();
  }

  take(markers: readonly TimelineMarker[]): number | undefined {
    const send = this.pending;
    const latest = markers.at(-1);
    if (!send || !latest || send.url !== location.href.split('#')[0]) return;
    const input = send.input.deref();
    if (!input?.isConnected || input.textContent?.trim()) return;
    if (send.previous) {
      const previous = send.previous.deref();
      if (!previous || markers.at(-2)?.element.closest(GEMINI_REACT_USER_TURN_HOST) !== previous)
        return;
    } else if (markers.length !== 1) return;
    if (
      fingerprint(latest.summary) !== send.fingerprint ||
      timestampAccountSuffix() !== send.account
    )
      return;
    this.clear();
    return send.at;
  }

  clear(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
  }

  stop(): void {
    this.lifetime.abort();
    this.keys.stop();
    this.clear();
  }
}

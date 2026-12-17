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
import { normalizeTurnText } from '../timeline/normalizeTurnText';
import { timestampAccountSuffix } from './messageTimestampIdentity';

function mainEditor(): HTMLElement | undefined {
  const candidates = getBundledGeminiSelectorView().profiles['composer.candidates'].join(',');
  const inputs = findOwnedGeminiMainInputs(document).filter(
    (el) =>
      el.dataset.lexicalEditor === 'true' &&
      el.matches(candidates) &&
      el.closest('form')?.closest('[data-chat-composer-dock]'),
  );
  return inputs.length === 1 ? inputs[0] : undefined;
}

/** A first send can straddle both the draft route and the history baseline.
 * Keep only a short-lived fingerprint until a fresh, keyed prompt confirms it. */
export class ReactSendTime {
  private readonly lifetime = new AbortController();
  private sendKey: EffectiveSendKey = 'host';
  private readonly keys = followGeminiSendKey((key) => {
    this.sendKey = key;
  });
  private timer: number | null = null;
  private clearing: MutationObserver | null = null;
  private pending: {
    at: number;
    url: string;
    account: string;
    input: WeakRef<HTMLElement>;
    cleared: boolean;
    prompt?: WeakRef<HTMLElement>;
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
    const input = mainEditor();
    if (!input || !form.contains(input) || (keyboard && !input.contains(target))) return;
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
      cleared: false,
      previous: previous ? new WeakRef(previous) : null,
      fingerprint: hashString53(normalizeTurnText(text)),
    };
    // Catch a clear before a follow-up draft, including replacing the editor
    // without ever mutating its text. A whole dock can also remount before take().
    this.clearing = new MutationObserver(() => this.checkClear());
    this.clearing.observe(input, { subtree: true, childList: true, characterData: true });
    this.clearing.observe(form, { subtree: true, childList: true });
    this.timer = window.setTimeout(() => this.clear(), 30_000);
  }

  private checkClear(): void {
    const send = this.pending;
    if (!send || send.cleared) return;
    const original = send.input.deref();
    if (!original || original.textContent?.trim()) {
      if (original?.isConnected) return;
      const replacement = mainEditor();
      if (!replacement || replacement.textContent?.trim()) return;
    }
    send.cleared = true;
    this.clearing?.disconnect();
    this.clearing = null;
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

  take(markers: readonly TimelineMarker[], keyed: boolean): number | undefined {
    const send = this.pending;
    const latest = markers.at(-1);
    if (!send || !latest || send.url !== location.href.split('#')[0]) return;
    this.checkClear();
    if (!send.cleared || timestampAccountSuffix() !== send.account) return;
    if (send.prompt && send.prompt.deref() !== latest.element) return;
    if (send.previous) {
      const previous = send.previous.deref();
      if (!previous || markers.at(-2)?.element.closest(GEMINI_REACT_USER_TURN_HOST) !== previous)
        return;
    } else if (markers.length !== 1) return;
    if (hashString53(latest.summary) !== send.fingerprint) return;
    if (!keyed) {
      // The send is now bound to this exact prompt. Only its reply id is
      // outstanding, which may take minutes for a thinking model.
      send.prompt ??= new WeakRef(latest.element);
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
      return;
    }
    this.clear();
    return send.at;
  }

  clear(): void {
    this.clearing?.disconnect();
    this.clearing = null;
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

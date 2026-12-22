(function () {
  'use strict';
  if (window.__gvPreventAutoScrollInstalled) return;
  window.__gvPreventAutoScrollInstalled = true;

  const BRIDGE_ID = 'gv-prevent-auto-scroll-bridge';
  // Packaged on purpose, with no online copy: the nested chat ancestors and fixed sidebar
  // exclusions already cover the proven targets, and passing the same values over the
  // page-writable bridge would add validation and per-event reads without changing a target.
  const CHAT_SCROLL_SELECTOR = [
    '#chat-history',
    'infinite-scroller.chat-history',
    '.chat-history-scroll-container',
    'chat-window',
    'chat-window-content',
    '.conversation-container',
    '[data-chat-scrollport]',
  ].join(', ');
  const SIDEBAR_SELECTOR = [
    'bard-sidenav',
    'side-navigation-content',
    '[data-test-id="overflow-container"]',
    '[data-test-id="all-conversations"]',
    'expandable-section[data-test-id="chats-expandable-section"]',
    '[data-test-id="conversation"]',
    '.gv-folder-container',
    '.gv-gems-inline-list',
  ].join(', ');
  // Let Gemini restore the latest turn after load / conversation switches (#741).
  const INITIAL_NATIVE_SCROLL_ALLOW_MS = 8000;
  const ROUTE_NATIVE_SCROLL_ALLOW_MS = 4000;
  // Ignore route-driven re-allow briefly after submit so Enter-while-reading stays blocked.
  const SUBMIT_ROUTE_GRACE_MS = 5000;
  // Gemini's own "Scroll to bottom" button above the composer (#1136).
  const SCROLL_TO_BOTTOM_BUTTON_SELECTOR = [
    'back-to-bottom-fab',
    '.back-to-bottom-fab',
    '[data-testid="back-to-bottom-fab"]',
    '[data-test-id="back-to-bottom-fab"]',
  ].join(', ');
  // Gemini scrolls from the click handler; the margin covers a follow-up frame.
  const USER_SCROLL_TO_BOTTOM_ALLOW_MS = 1500;
  const PAGE_SCROLLBAR_MAX_WIDTH_PX = 20;
  const SEND_BUTTON_TEXT_RE =
    /\b(send|submit|run|update)\b|发送|提交|傳送|送出|送信|전송|enviar|envoyer|senden|отправ|إرسال|运行|執行|実行|실행|更新/i;

  let nativeScrollAllowedUntil = Date.now() + INITIAL_NATIVE_SCROLL_ALLOW_MS;
  let lastSubmitIntentAt = 0;
  let lastUrl = location.href;

  function isEnabled() {
    const bridge = document.getElementById(BRIDGE_ID);
    return bridge && bridge.dataset.enabled === 'true';
  }

  function isCtrlEnterSendEnabled() {
    const bridge = document.getElementById(BRIDGE_ID);
    return bridge && bridge.dataset.ctrlEnterSend === 'true';
  }

  function allowNativeScrollFor(durationMs) {
    const now = Date.now();
    if (now - lastSubmitIntentAt < SUBMIT_ROUTE_GRACE_MS) return;
    nativeScrollAllowedUntil = Math.max(nativeScrollAllowedUntil, now + durationMs);
  }

  function cancelNativeScrollAllow() {
    if (!isEnabled()) return;
    nativeScrollAllowedUntil = 0;
  }

  /** The user asked for the bottom: let Gemini scroll there even right after a submit. */
  function allowUserScrollToBottom() {
    if (!isEnabled()) return;
    nativeScrollAllowedUntil = Date.now() + USER_SCROLL_TO_BOTTOM_ALLOW_MS;
  }

  function markSubmitIntent() {
    if (!isEnabled()) return;
    lastSubmitIntentAt = Date.now();
    // Block immediately: do not wait out a lingering restore-allow window.
    nativeScrollAllowedUntil = 0;
  }

  /**
   * When enabled, block downward chat auto-scroll except during short restore
   * windows after load / route change. Actual blocks still require isScrolledUp.
   */
  function shouldBlockAutoScroll() {
    return isEnabled() && Date.now() >= nativeScrollAllowedUntil;
  }

  function isSidebarElement(el) {
    return el instanceof Element && Boolean(el.closest(SIDEBAR_SELECTOR));
  }

  function isChatScrollElement(el) {
    if (el === window) return true;
    if (!(el instanceof Element)) return false;
    if (isSidebarElement(el)) return false;
    return Boolean(el.matches(CHAT_SCROLL_SELECTOR) || el.closest(CHAT_SCROLL_SELECTOR));
  }

  /**
   * The narrow, tall column over the inline-end edge of `scroller`: a scrollbar the page draws.
   * Found by shape because its markers on Gemini are unconfirmed. Voyager's own 24px timeline
   * rail is too wide to match.
   */
  function isOnPageScrollbar(target, scroller) {
    if (!(target instanceof Element) || scroller.contains(target)) return false;
    const area = scroller.getBoundingClientRect();
    const rtl = getComputedStyle(scroller).direction === 'rtl';
    for (let el = target; el && !el.contains(scroller); el = el.parentElement) {
      const box = el.getBoundingClientRect();
      if (box.width > PAGE_SCROLLBAR_MAX_WIDTH_PX) return false;
      const gap = rtl ? box.left - area.left : area.right - box.right;
      const atEdge = Math.abs(gap) <= PAGE_SCROLLBAR_MAX_WIDTH_PX;
      const beside = box.top < area.bottom && box.bottom > area.top;
      if (box.width > 0 && atEdge && beside && box.height >= area.height / 2) return true;
    }
    return false;
  }

  /**
   * Gemini's React page hides the native scrollbar and draws its own beside the scrollport, so a
   * person's drag, track press or wheel on it arrives as a page-script scroll (#1182). Those
   * writes run inside the pointer event itself. Automatic scrolls do not, so they stay blocked
   * even while the thumb is held.
   */
  function isPageScrollbarGesture(el) {
    const event = window.event;
    if (!event?.isTrusted || !(el instanceof Element)) return false;
    const pressed =
      (event.type === 'pointerdown' || event.type === 'pointermove') && event.buttons & 1;
    return Boolean(pressed || event.type === 'wheel') && isOnPageScrollbar(event.target, el);
  }

  function handlePossibleRouteChange() {
    setTimeout(() => {
      if (location.href === lastUrl) return;
      lastUrl = location.href;
      allowNativeScrollFor(ROUTE_NATIVE_SCROLL_ALLOW_MS);
    }, 0);
  }

  function wrapHistoryMethod(name) {
    const original = history[name];
    if (typeof original !== 'function') return;
    history[name] = function (...args) {
      const result = original.apply(this, args);
      handlePossibleRouteChange();
      return result;
    };
  }

  function isEditableTarget(target) {
    if (!(target instanceof Element)) return false;
    const editable = target.closest('textarea, input, [contenteditable], [role="textbox"]');
    if (!editable) return false;
    const contentEditable = editable.getAttribute('contenteditable');
    return !contentEditable || contentEditable.toLowerCase() !== 'false';
  }

  function closestButton(target) {
    if (!(target instanceof Element)) return null;
    return target.closest('button, [role="button"]');
  }

  function isLikelySendButton(button) {
    if (!button) return false;
    const text = [
      button.getAttribute('aria-label'),
      button.getAttribute('title'),
      button.getAttribute('data-tooltip'),
      button.getAttribute('data-test-id'),
      button.textContent,
    ]
      .filter(Boolean)
      .join(' ');

    if (SEND_BUTTON_TEXT_RE.test(text)) return true;

    const icon = button.querySelector(
      'mat-icon[fonticon], .material-icons, .material-symbols-rounded',
    );
    const iconName = icon?.getAttribute('fonticon') || icon?.textContent?.trim();
    return iconName === 'send' || iconName === 'play_arrow';
  }

  function handleUserScrollIntent(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (isSidebarElement(target)) return;
    // Wheel/touch over nested message text still counts as chat reading intent.
    if (
      !target.closest(CHAT_SCROLL_SELECTOR) &&
      target !== document.documentElement &&
      target !== document.body
    ) {
      return;
    }
    cancelNativeScrollAllow();
  }

  document.addEventListener(
    'keydown',
    (event) => {
      // Safari may clear isComposing before the candidate-confirming Enter.
      if (
        event.key !== 'Enter' ||
        event.shiftKey ||
        event.altKey ||
        event.isComposing ||
        event.keyCode === 229
      )
        return;
      if (isCtrlEnterSendEnabled() && !event.ctrlKey && !event.metaKey) return;
      if (isEditableTarget(event.target)) markSubmitIntent();
    },
    true,
  );

  document.addEventListener(
    'click',
    (event) => {
      const button = closestButton(event.target);
      // A person's click only: isUserEvent is TypeScript, so this page script reads isTrusted itself.
      if (event.isTrusted && button?.closest(SCROLL_TO_BOTTOM_BUTTON_SELECTOR)) {
        allowUserScrollToBottom();
        return;
      }
      if (isLikelySendButton(button)) markSubmitIntent();
    },
    true,
  );

  // User reading earlier turns: cancel any restore-allow window so delayed
  // Gemini scroll-to-bottom cannot yank them after the conversation settles.
  document.addEventListener('wheel', handleUserScrollIntent, { capture: true, passive: true });
  document.addEventListener('touchmove', handleUserScrollIntent, { capture: true, passive: true });

  wrapHistoryMethod('pushState');
  wrapHistoryMethod('replaceState');
  window.addEventListener('popstate', handlePossibleRouteChange, true);
  window.addEventListener('hashchange', handlePossibleRouteChange, true);
  window.addEventListener(
    'pageshow',
    () => allowNativeScrollFor(INITIAL_NATIVE_SCROLL_ALLOW_MS),
    true,
  );

  function getScrollTop(el) {
    if (el === window) return document.documentElement.scrollTop || document.body.scrollTop;
    return el.scrollTop;
  }

  function getScrollHeight(el) {
    if (el === window) return document.documentElement.scrollHeight || document.body.scrollHeight;
    return el.scrollHeight;
  }

  function getClientHeight(el) {
    if (el === window) return document.documentElement.clientHeight || window.innerHeight;
    return el.clientHeight;
  }

  function isScrolledUp(el) {
    const st = getScrollTop(el);
    const sh = getScrollHeight(el);
    const ch = getClientHeight(el);
    // If not scrollable or very small
    if (sh <= ch + 10) return false;
    return sh - st - ch > 150;
  }

  function isScrollingDownTo(el, args) {
    if (args.length === 0) return false;
    let targetY = undefined;
    if (args.length === 1 && args[0] && typeof args[0] === 'object') {
      if ('top' in args[0]) targetY = args[0].top;
    } else if (args.length >= 2) {
      targetY = args[1];
    }

    if (targetY === undefined) return false;
    const currentScrollTop = getScrollTop(el);
    return targetY > currentScrollTop;
  }

  function isScrollingDownBy(args) {
    if (args.length === 0) return false;
    if (args.length === 1 && args[0] && typeof args[0] === 'object') {
      return args[0].top > 0;
    } else if (args.length >= 2) {
      return args[1] > 0;
    }
    return false;
  }

  function shouldBlockScrollTo(el, args) {
    if (!shouldBlockAutoScroll()) return false;
    if (!isChatScrollElement(el)) return false;
    if (isScrolledUp(el) && isScrollingDownTo(el, args) && !isPageScrollbarGesture(el)) {
      return true;
    }
    return false;
  }

  function shouldBlockScrollBy(el, args) {
    if (!shouldBlockAutoScroll()) return false;
    if (!isChatScrollElement(el)) return false;
    if (isScrolledUp(el) && isScrollingDownBy(args) && !isPageScrollbarGesture(el)) {
      return true;
    }
    return false;
  }

  const originalWindowScrollTo = window.scrollTo;
  window.scrollTo = function (...args) {
    if (shouldBlockScrollTo(window, args)) return;
    return originalWindowScrollTo.apply(this, args);
  };

  const originalWindowScrollBy = window.scrollBy;
  window.scrollBy = function (...args) {
    if (shouldBlockScrollBy(window, args)) return;
    return originalWindowScrollBy.apply(this, args);
  };

  function collectVerticalScrollPositions(target) {
    const positions = [];
    let ancestor = target.parentElement;
    while (ancestor) {
      if (isSidebarElement(ancestor)) break;
      if (isChatScrollElement(ancestor) && ancestor.scrollHeight > ancestor.clientHeight) {
        positions.push({ el: ancestor, top: getScrollTop(ancestor) });
      }
      ancestor = ancestor.parentElement;
    }
    positions.push({ el: window, top: getScrollTop(window) });
    return positions;
  }

  function restoreVerticalScrollPositions(positions) {
    for (const { el, top } of positions) {
      if (el === window) {
        originalWindowScrollTo.call(window, window.scrollX, top);
      } else {
        el.scrollTop = top;
      }
    }
  }

  const originalElementScrollTo = Element.prototype.scrollTo;
  Element.prototype.scrollTo = function (...args) {
    if (shouldBlockScrollTo(this, args)) return;
    return originalElementScrollTo.apply(this, args);
  };

  const originalElementScrollBy = Element.prototype.scrollBy;
  Element.prototype.scrollBy = function (...args) {
    if (shouldBlockScrollBy(this, args)) return;
    return originalElementScrollBy.apply(this, args);
  };

  const originalScrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...args) {
    if (shouldBlockAutoScroll() && isChatScrollElement(this)) {
      let ancestor = this.parentElement;
      let blocked = false;
      while (ancestor) {
        if (isSidebarElement(ancestor)) break;
        if (ancestor.scrollHeight > ancestor.clientHeight) {
          if (!isChatScrollElement(ancestor)) {
            if (ancestor === document.body || ancestor === document.documentElement) {
              ancestor = null;
            }
            break;
          }
          if (isScrolledUp(ancestor)) {
            const rect = this.getBoundingClientRect();
            if (rect.top > (window.innerHeight || document.documentElement.clientHeight)) {
              blocked = true;
            } else if (rect.bottom > ancestor.getBoundingClientRect().bottom) {
              blocked = true;
            }
            break;
          }
        }
        ancestor = ancestor.parentElement;
      }
      if (!ancestor && isScrolledUp(window)) {
        const rect = this.getBoundingClientRect();
        if (rect.top > (window.innerHeight || document.documentElement.clientHeight)) {
          blocked = true;
        }
      }

      if (blocked) {
        const positions = collectVerticalScrollPositions(this);
        // Gemini's native call has sidebar layout side effects; undo only its vertical chat scroll.
        try {
          return originalScrollIntoView.apply(this, args);
        } finally {
          restoreVerticalScrollPositions(positions);
        }
      }
    }
    return originalScrollIntoView.apply(this, args);
  };

  const originalScrollTopDescriptor = Object.getOwnPropertyDescriptor(
    Element.prototype,
    'scrollTop',
  );
  if (
    originalScrollTopDescriptor?.configurable &&
    typeof originalScrollTopDescriptor.get === 'function' &&
    typeof originalScrollTopDescriptor.set === 'function'
  ) {
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: originalScrollTopDescriptor.configurable,
      enumerable: originalScrollTopDescriptor.enumerable,
      get: originalScrollTopDescriptor.get,
      set: function (value) {
        if (shouldBlockAutoScroll() && isChatScrollElement(this) && isScrolledUp(this)) {
          const currentVal = originalScrollTopDescriptor.get.call(this);
          if (value > currentVal && !isPageScrollbarGesture(this)) {
            return;
          }
        }
        return originalScrollTopDescriptor.set.call(this, value);
      },
    });
  }
})();

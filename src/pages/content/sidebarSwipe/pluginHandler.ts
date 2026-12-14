import { isProvenGeminiSidebarToggle } from '@/core/gemini/sidebar/actions';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { isSidebarPinnedOpen } from '../sidebarAutoHide';
import { getSidebarToggleState, getSidenavElement } from '../sidebarAutoHide/sidebarDom';

const GAP_MS = 160;
const EXCLUDED =
  'pre,code,table,textarea,input,select,[contenteditable]:not([contenteditable="false"]),dialog,[role="dialog"],[role="menu"],[role="slider"]';

// Leave a whole gesture to its scroll container, including momentum at either end.
function ownsScroll(event: WheelEvent): boolean {
  for (const node of event.composedPath()) {
    if (node === document.body || node === document.documentElement) break;
    if (node instanceof ShadowRoot) return true;
    if (!(node instanceof HTMLElement)) continue;
    if (node.matches(EXCLUDED)) return true;
    if (
      node.clientWidth &&
      node.scrollWidth > node.clientWidth + 1 &&
      /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowX)
    )
      return true;
  }
  return false;
}

function targetFor(open: boolean): HTMLButtonElement | null {
  if (!open && isSidebarPinnedOpen()) return null;
  // Some Gemini layouts expose only the native expanded-state relationship.
  const { button, collapsed } = getSidebarToggleState();
  const control =
    button ??
    Array.from(document.querySelectorAll('button[aria-controls][aria-expanded]')).find(
      isProvenGeminiSidebarToggle,
    );
  if (
    !control ||
    control.disabled ||
    control.closest(
      '[hidden],[inert],[aria-hidden="true"],[role="dialog"],dialog,form,article,[contenteditable]',
    )
  )
    return null;
  const rect = control.getBoundingClientRect();
  if (
    !rect.width ||
    !rect.height ||
    rect.right <= 0 ||
    rect.bottom <= 0 ||
    rect.left >= innerWidth ||
    rect.top >= innerHeight ||
    getComputedStyle(control).visibility !== 'visible'
  )
    return null;
  if (control.hasAttribute('aria-controls') && !isProvenGeminiSidebarToggle(control)) return null;
  const expanded = control.getAttribute('aria-expanded');
  if (expanded === 'true' || expanded === 'false')
    return (expanded === 'false') === open ? control : null;
  if (
    !getSidenavElement() &&
    !/^(open|close) sidebar$/i.test(control.getAttribute('aria-label') ?? '')
  )
    return null;
  return collapsed === open ? control : null;
}

export function activateGeminiSidebarSwipe(scope: PluginScope): void {
  let last = -Infinity;
  let direction = 0;
  let distance = 0;
  let ignored = false;
  let consumed = false;
  let target: WeakRef<EventTarget> | null = null;

  scope.on(
    window,
    'wheel',
    (event) => {
      const { deltaX, deltaY, timeStamp } = event;
      if (timeStamp - last > GAP_MS) {
        ignored = consumed = false;
        direction = distance = 0;
        target = null;
      }
      last = timeStamp;
      if (ignored) return;
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        event.buttons ||
        !deltaX ||
        Math.abs(deltaX) <= 1.4 * Math.abs(deltaY)
      ) {
        ignored = true;
        return;
      }

      const sign = Math.sign(deltaX);
      if (!event.target) return;
      if (target?.deref() !== event.target || direction !== sign) {
        if (ownsScroll(event)) {
          ignored = true;
          return;
        }
        target = new WeakRef(event.target);
      }
      let control: HTMLButtonElement | null = null;
      if (direction !== sign) {
        // Claim the first cancelable event only for a possible transition.
        // Don't suppress browser history across the entire page with global CSS.
        control = event.cancelable ? targetFor(sign < 0) : null;
        if (!control) {
          ignored = true;
          return;
        }
        direction = sign;
        distance = 0;
        consumed = false;
      }
      if (event.cancelable) event.preventDefault();
      if (consumed) return;
      const scale =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? innerWidth
            : 1;
      distance += Math.abs(deltaX) * scale;
      if (distance < (innerWidth < 768 ? 24 : 40)) return;
      consumed = true;
      // Re-read after React or Angular replaces the toolbar during a swipe.
      (control ?? targetFor(sign < 0))?.click();
    },
    { passive: false, capture: true },
  );
}

// @vitest-environment-options { "url": "https://gemini.google.com/app/chat" }
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

import { mountRealGeminiSidebar } from '@/core/gemini/sidebar/__tests__/realSidebarFixture';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { keepSidebarExpanded } from '../../sidebarAutoHide';
import { activateGeminiSidebarSwipe } from '../pluginHandler';

let scope: PluginScope;
let toggle: HTMLButtonElement;
let main: HTMLElement;
let at: number;
function wheel(x: number, init: WheelEventInit = {}, target: HTMLElement = main) {
  const e = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    composed: true,
    deltaX: x,
    ...init,
  });
  Object.defineProperty(e, 'timeStamp', { value: (at += 12) });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}
function visible(el: HTMLElement, width = 30) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(5, 5, width, 30));
}
beforeEach(() => {
  at = 0;
  document.body.innerHTML =
    '<main></main><bard-sidenav class="collapsed"></bard-sidenav><button data-test-id="side-nav-menu-button"></button>';
  main = document.querySelector('main')!;
  toggle = document.querySelector('button')!;
  visible(toggle);
  visible(document.querySelector('bard-sidenav')!, 300);
  toggle.addEventListener('click', () =>
    document.querySelector('bard-sidenav')?.classList.toggle('collapsed'),
  );
  scope = new PluginScope();
  activateGeminiSidebarSwipe(scope);
});
afterEach(async () => {
  await scope.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
describe('Gemini sidebar swipes', () => {
  it('opens once, absorbs momentum, supports a deliberate reversal and leaves history alone at rest', () => {
    const click = vi.spyOn(toggle, 'click');
    expect(wheel(-15)).toBe(true);
    expect(click).not.toHaveBeenCalled();
    expect(wheel(-30)).toBe(true);
    expect(wheel(-120)).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
    expect(wheel(66)).toBe(true);
    expect(click).toHaveBeenCalledTimes(2);
    at += 300;
    expect(wheel(55)).toBe(false);
  });
  it('recognizes the native drawer by its controlled sidebar and respects its current state', () => {
    document.body.replaceChildren();
    const page = mountRealGeminiSidebar(2);
    visible(page.toggle);
    const click = vi.spyOn(page.toggle, 'click');
    vi.stubGlobal('innerWidth', 420);
    expect(wheel(25, {}, page.chatWindow)).toBe(true);
    expect(click).toHaveBeenCalledOnce();
    at += 500;
    expect(wheel(-56, {}, page.chatWindow)).toBe(false);
    page.toggle.setAttribute('aria-expanded', 'false');
    at += 500;
    expect(wheel(-1, { deltaMode: WheelEvent.DOM_DELTA_PAGE }, page.chatWindow)).toBe(true);
    expect(click).toHaveBeenCalledTimes(2);
  });
  it('skips editors, code, tables, scrollable areas at their edge and their inertial tail', () => {
    main.innerHTML =
      '<pre><code>abc</code></pre><table><tbody><tr><td></td></tr></tbody></table><textarea></textarea><div style="overflow-x:auto"></div>';
    const scroller = main.querySelector('div')!;
    Object.defineProperties(scroller, { clientWidth: { value: 150 }, scrollWidth: { value: 300 } });
    const click = vi.spyOn(toggle, 'click');
    for (const el of main.querySelectorAll<HTMLElement>('code,td,textarea,div')) {
      at += 200;
      expect(wheel(-80, {}, el)).toBe(false);
      expect(wheel(-80)).toBe(false);
    }
    expect(click).not.toHaveBeenCalled();
  });
  it.each([
    { ctrlKey: true },
    { shiftKey: true },
    { metaKey: true },
    { altKey: true },
    { deltaY: 86 },
    { cancelable: false },
  ])('leaves modified and vertical events alone %o', (init) => {
    expect(wheel(-80, init)).toBe(false);
    expect(document.querySelector('.collapsed')).not.toBeNull();
  });
  it('checks the actual toggle again and never clicks a detached or hidden one', () => {
    const click = vi.spyOn(toggle, 'click');
    expect(wheel(-20)).toBe(true);
    toggle.remove();
    wheel(-40);
    expect(click).not.toHaveBeenCalled();
    at += 180;
    document.body.appendChild(toggle);
    toggle.disabled = true;
    expect(wheel(-75)).toBe(false);
    toggle.disabled = false;
    toggle.style.visibility = 'hidden';
    at += 180;
    expect(wheel(-75)).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });
  it('does not collapse a pinned sidebar or keep a listener after disposal', async () => {
    const release = keepSidebarExpanded();
    try {
      expect(wheel(48)).toBe(false);
    } finally {
      release();
    }
    at += 200;
    expect(wheel(3, { deltaMode: WheelEvent.DOM_DELTA_LINE })).toBe(true);
    await scope.dispose();
    at += 500;
    expect(wheel(-56)).toBe(false);
  });
});

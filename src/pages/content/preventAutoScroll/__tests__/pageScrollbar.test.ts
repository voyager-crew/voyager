import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Gemini's React page hides the native scrollbar and draws a Base UI ScrollArea one beside the
 * chat scrollport. Its handlers move the chat by writing `scrollTop`, as page script (#1182).
 */
const SCROLL_HEIGHT = 22462;
const CLIENT_HEIGHT = 900;
const MAX_SCROLL = SCROLL_HEIGHT - CLIENT_HEIGHT;
const MAX_THUMB_OFFSET = CLIENT_HEIGHT - 48;
const START = 8000;

const nativeScrollTop = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!;
const nativeEvent = Object.getOwnPropertyDescriptor(window, 'event')!;
let positions: WeakMap<Element, number>;
let scrollport: HTMLElement;
let message: HTMLElement;
let track: HTMLElement;
let thumb: HTMLElement;

function mountChat(): void {
  document.body.innerHTML = `<header>Gemini</header><div data-chat-container>
    <div role="presentation">
      <div data-chat-scrollport data-id><div role="presentation"><article><p>answer</p></article></div></div>
      <div data-track data-orientation="vertical" data-id aria-hidden="true"><div data-thumb></div></div>
    </div>
    <div role="separator" aria-orientation="vertical"></div>
    <aside><div data-id></div><div data-panel-track data-orientation="vertical" data-id aria-hidden="true"></div></aside>
    <div data-chat-composer-dock><button type="button">model</button></div>
  </div>`;
  scrollport = document.querySelector<HTMLElement>('[data-chat-scrollport]')!;
  message = scrollport.querySelector('p')!;
  track = document.querySelector<HTMLElement>('[data-track]')!;
  thumb = document.querySelector<HTMLElement>('[data-thumb]')!;
  Object.defineProperty(scrollport, 'scrollHeight', { value: SCROLL_HEIGHT });
  Object.defineProperty(scrollport, 'clientHeight', { value: CLIENT_HEIGHT });
  positions.set(scrollport, START);

  // The arithmetic and write path of Base UI's ScrollAreaRoot and ScrollAreaScrollbar.
  let startY = 0;
  let startTop = 0;
  track.addEventListener('pointerdown', (event) => {
    if (event.target === track) {
      scrollport.scrollTop = ((event.clientY - 24) / MAX_THUMB_OFFSET) * MAX_SCROLL;
    }
    startY = event.clientY;
    startTop = scrollport.scrollTop;
  });
  thumb.addEventListener('pointermove', (event) => {
    scrollport.scrollTop = startTop + ((event.clientY - startY) / MAX_THUMB_OFFSET) * MAX_SCROLL;
  });
  track.addEventListener('wheel', (event) => {
    scrollport.scrollTop += event.deltaY;
  });
}

/** jsdom marks every dispatched event as scripted, so present the current one as a person's. */
function asPerson(run: () => void): void {
  Object.defineProperty(window, 'event', {
    configurable: true,
    get() {
      const event = nativeEvent.get!.call(window) as Event | undefined;
      return (
        event &&
        new Proxy(event, {
          get: (target, key) => (key === 'isTrusted' ? true : Reflect.get(target, key, target)),
        })
      );
    },
  });
  try {
    run();
  } finally {
    Object.defineProperty(window, 'event', nativeEvent);
  }
}

function pointer(target: Element, type: string, clientY: number, buttons = 1): void {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY, buttons }));
}

describe("prevent-auto-scroll and the page's own scrollbar", () => {
  const wrapped: [object, string][] = [
    [window, 'scrollTo'],
    [window, 'scrollBy'],
    [Element.prototype, 'scrollTo'],
    [Element.prototype, 'scrollBy'],
    [Element.prototype, 'scrollIntoView'],
    [history, 'pushState'],
    [history, 'replaceState'],
  ];
  const nativeMethods = wrapped.map(([owner, name]) => ({
    owner,
    name,
    own: Object.getOwnPropertyDescriptor(owner, name),
  }));
  const listening = new AbortController();

  // The page script installs once per page and cannot be uninstalled, so the file shares one copy.
  beforeAll(() => {
    vi.useFakeTimers();
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      enumerable: true,
      get(this: Element) {
        return positions.get(this) ?? 0;
      },
      set(this: Element, value: number) {
        const max = Math.max(0, this.scrollHeight - this.clientHeight);
        positions.set(this, Math.max(0, Math.min(value, max)));
      },
    });
    const spies = [document, window].map((target: EventTarget) => {
      const add = target.addEventListener.bind(target);
      return vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
        const given = typeof options === 'object' ? options : { capture: options };
        add(type, listener, { ...given, signal: listening.signal });
      });
    });
    new Function(readFileSync(resolve(process.cwd(), 'public/prevent-auto-scroll.js'), 'utf8'))();
    for (const spy of spies) spy.mockRestore();
    // Past the window in which Gemini may restore the latest turn.
    vi.advanceTimersByTime(10_000);
  });

  beforeEach(() => {
    positions = new WeakMap();
    mountChat();
    const bridge = document.createElement('div');
    bridge.id = 'gv-prevent-auto-scroll-bridge';
    bridge.dataset.enabled = 'true';
    document.body.appendChild(bridge);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  afterAll(() => {
    listening.abort();
    for (const { owner, name, own } of nativeMethods) {
      if (own) Object.defineProperty(owner, name, own);
      else Reflect.deleteProperty(owner, name);
    }
    Object.defineProperty(Element.prototype, 'scrollTop', nativeScrollTop);
    delete (window as Window & { __gvPreventAutoScrollInstalled?: boolean })
      .__gvPreventAutoScrollInstalled;
    vi.useRealTimers();
  });

  it('lets a person drag the thumb down as well as up', () => {
    asPerson(() => {
      pointer(thumb, 'pointerdown', 300);
      pointer(thumb, 'pointermove', 200);
      expect(scrollport.scrollTop).toBeCloseTo(START - (100 / MAX_THUMB_OFFSET) * MAX_SCROLL);
      pointer(thumb, 'pointermove', 400);
      expect(scrollport.scrollTop).toBeCloseTo(START + (100 / MAX_THUMB_OFFSET) * MAX_SCROLL);
    });
  });

  it('lets a person jump down by pressing the track and scroll down with the wheel over it', () => {
    asPerson(() => {
      pointer(track, 'pointerdown', 450);
      expect(scrollport.scrollTop).toBeCloseTo((426 / MAX_THUMB_OFFSET) * MAX_SCROLL);
      const before = scrollport.scrollTop;
      track.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 120 }));
      expect(scrollport.scrollTop).toBeCloseTo(before + 120);
    });
  });

  it("still blocks Gemini's auto-scroll between the moves of a held thumb", () => {
    asPerson(() => {
      pointer(thumb, 'pointerdown', 300);
      pointer(thumb, 'pointermove', 200);
      const reading = scrollport.scrollTop;
      scrollport.scrollTop = SCROLL_HEIGHT;
      expect(scrollport.scrollTop).toBe(reading);
    });
  });

  it('still blocks scrolls from gestures that are not on a scrollbar', () => {
    const jump = () => {
      scrollport.scrollTop = SCROLL_HEIGHT;
    };
    const button = document.querySelector('button')!;
    for (const type of ['pointerdown', 'pointermove', 'wheel']) {
      message.addEventListener(type, jump);
    }
    button.addEventListener('pointerdown', jump);
    document.body.addEventListener('pointermove', jump);
    asPerson(() => {
      pointer(message, 'pointerdown', 300);
      pointer(message, 'pointermove', 400);
      message.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 120 }));
      pointer(button, 'pointerdown', 850);
      pointer(document.body, 'pointermove', 850, 0);
    });
    expect(scrollport.scrollTop).toBe(START);
  });

  it.each(['header', '[role="separator"]', '[data-panel-track]', '[data-chat-composer-dock]'])(
    'still blocks a scroll the page makes while a person presses, drags or wheels on %s',
    (selector) => {
      const target = document.querySelector(selector)!;
      for (const type of ['pointerdown', 'pointermove', 'wheel']) {
        target.addEventListener(type, () => {
          scrollport.scrollTop = SCROLL_HEIGHT;
          scrollport.scrollTo(0, SCROLL_HEIGHT);
          scrollport.scrollBy(0, SCROLL_HEIGHT);
        });
      }
      asPerson(() => {
        pointer(target, 'pointerdown', 300);
        pointer(target, 'pointermove', 400);
        target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 120 }));
      });
      expect(scrollport.scrollTop).toBe(START);
    },
  );

  it('still blocks a scripted drag', () => {
    pointer(thumb, 'pointerdown', 300);
    pointer(thumb, 'pointermove', 400);
    expect(scrollport.scrollTop).toBe(START);
  });
});

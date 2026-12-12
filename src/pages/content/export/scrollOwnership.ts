/** The last crawl of a scroller owns its position, including delayed corrections.
 * The host can reuse the element while another run is still settling. */
const owners = new WeakMap<Element, AbortController>();

export function claimExportScroll(scroller: HTMLElement) {
  owners.get(scroller)?.abort();
  const owner = new AbortController();
  const { signal } = owner;
  owners.set(scroller, owner);
  const release = () => owner.abort();
  signal.addEventListener('abort', () => owners.delete(scroller), { once: true });

  return {
    signal,
    release,
    // A virtualizer's own scroll events do not indicate user intent. Watch
    // direct input only during restoration, never the crawl's scripted wheel.
    watchInput() {
      if (signal.aborted) return;
      for (const event of ['wheel', 'touchstart', 'pointerdown']) {
        scroller.addEventListener(event, release, { capture: true, passive: true, signal });
      }
      scroller.ownerDocument.addEventListener(
        'keydown',
        (event) => {
          if (
            ['ArrowDown', 'ArrowUp', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)
          )
            release();
        },
        { capture: true, signal },
      );
    },
  };
}

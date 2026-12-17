import { describe, expect, it, vi } from 'vitest';

import { mountTimelineStylePreview } from '../timelineStylePreview';
import { setupTimelineViewFixture } from './timelineViewFixture';

describe('TimelineView scrollbar placement', () => {
  const fixture = setupTimelineViewFixture();

  it('does not count the right border as part of the native scrollbar', () => {
    const { view, viewport, bar } = fixture();
    viewport.style.borderRight = '2px solid red';
    Object.defineProperties(viewport, {
      offsetWidth: { value: 800 },
      clientWidth: { value: 798, configurable: true },
      scrollHeight: { value: 2000 },
    });
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(window.innerWidth - 814, 0, 800, 400),
    );
    view.render();
    const inset = () => bar.style.getPropertyValue('--gv-timeline-scrollbar-inset');
    expect(inset()).toBe('');
    Object.defineProperty(viewport, 'clientWidth', { value: 781 });
    view.render();
    expect(inset()).toBe('31px');
  });

  it('anchors the guide to a dragged rail even with a right gutter in RTL', async () => {
    const { bar } = fixture();
    bar.style.setProperty('--gv-timeline-scrollbar-inset', '25px');
    bar.style.left = '100px';
    const guide = mountTimelineStylePreview('is-ruler', bar);
    try {
      guide.element.dir = 'rtl';
      expect(guide.element.style.left).toBe('100px');
      expect(guide.element.style.right).toBe('auto');
      bar.style.left = '';
      bar.style.right = '25px';
      await Promise.resolve();
      expect(guide.element.style.left).toBe('');
      expect(guide.element.style.right).toBe('25px');
    } finally {
      guide.destroy();
    }
  });

  it('reserves a stable native gutter before the first overflow', () => {
    const { view, viewport, bar } = fixture();
    viewport.style.scrollbarGutter = 'stable';
    Object.defineProperties(viewport, {
      offsetWidth: { value: 800 },
      clientWidth: { value: 783 },
      scrollHeight: { value: 400 },
      clientHeight: { value: 400 },
    });
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(window.innerWidth - 800, 0, 800, 400),
    );
    view.render();
    expect(bar.style.getPropertyValue('--gv-timeline-scrollbar-inset')).toBe('17px');
  });

  it('keeps the rail out of a native conversation scrollbar near the page edge', () => {
    let resized!: (entries: { target: Element }[]) => void;
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: typeof resized) {
          resized = callback;
        }
        observe = observe;
        disconnect() {}
      },
    );
    const { view, viewport, bar } = fixture();
    expect(observe).toHaveBeenCalledWith(viewport);
    // The conversation ends 8px inside the page and has a 17px classic scrollbar.
    const right = window.innerWidth - 8;
    Object.defineProperties(viewport, {
      offsetWidth: { value: 800 },
      clientWidth: { value: 783, configurable: true },
      scrollHeight: { value: 2000 },
    });
    const measure = vi
      .spyOn(viewport, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(right - 800, 0, 800, 400));
    resized([{ target: viewport }]);
    const inset = () => parseFloat(bar.style.getPropertyValue('--gv-timeline-scrollbar-inset'));
    expect(inset()).toBeGreaterThanOrEqual(25);
    view.placement.restorePosition({ version: 2, topPercent: 10, leftPercent: 99 });
    expect(parseFloat(bar.style.left) + 24).toBeLessThanOrEqual(right - 17);
    expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    measure.mockClear();
    view.updateVirtualRangeAndRender('scroll');
    expect(measure).not.toHaveBeenCalled();

    // An open side panel moves the scrollbar clear of the rail.
    measure.mockReturnValue(new DOMRect(right - 1000, 0, 800, 400));
    view.render();
    expect(bar.style.getPropertyValue('--gv-timeline-scrollbar-inset')).toBe('');
    expect(parseFloat(bar.style.left) + 24).toBe(window.innerWidth - 10);

    // Overlay scrollbars take no layout space.
    measure.mockReturnValue(new DOMRect(right - 800, 0, 800, 400));
    Object.defineProperty(viewport, 'clientWidth', { value: 800 });
    view.render();
    expect(bar.style.getPropertyValue('--gv-timeline-scrollbar-inset')).toBe('');
  });
});

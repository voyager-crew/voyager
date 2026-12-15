import { afterEach, beforeEach, vi } from 'vitest';

import { TimelineState } from '@/features/timeline/TimelineState';
import { createGeminiTimelineStoragePolicy } from '@/pages/content/timeline/GeminiTimelineStorage';

import { TimelineHierarchyGeometry } from '../TimelineHierarchyGeometry';
import { TimelineView } from '../TimelineView';

export function setupTimelineViewFixture() {
  const views: TimelineView[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.clearAllMocks();
  });

  afterEach(() => {
    views.splice(0).forEach((view) => view.destroy());
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function fixture(
    count = 2,
    options: {
      mountAnchor?: HTMLElement;
      storagePrefix?: string;
      position?: 'left' | 'right';
    } = {},
  ) {
    const viewport = document.createElement('div');
    Object.defineProperty(viewport, 'clientHeight', { value: 400 });
    const state = new TimelineState(() => {}, createGeminiTimelineStoragePolicy());
    state.replaceMarkers(
      Array.from({ length: count }, (_, index) => ({
        id: `s-${index}`,
        element: document.createElement('div'),
        summary: `Turn ${index}`,
        assistantSummary: '',
        baseN: index / Math.max(1, count - 1),
        starred: false,
      })),
    );
    const onResize = vi.fn();
    const geometry = new TimelineHierarchyGeometry(
      () => state.markers,
      (id) => state.hierarchy.getMarkerLevel(id),
      (id) => state.hierarchy.isMarkerCollapsed(id),
    );
    const view = new TimelineView(state, geometry, {
      ...options,
      getViewport: () => viewport,
      getActiveId: () => null,
      navigate: vi.fn(),
      search: vi.fn(),
      onStyleChange: vi.fn(),
      onResize,
    });
    views.push(view);
    view.mount();
    const { timelineBar: bar, track, trackContent, sliderHandle: handle } = view.ui;
    Object.defineProperty(bar, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(track, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(bar, 'setPointerCapture', { value: vi.fn() });
    Object.defineProperty(handle, 'setPointerCapture', { value: vi.fn() });
    vi.spyOn(bar!, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 24, 400));
    state.markers.forEach((marker, index) => {
      Object.defineProperty(marker.element, 'offsetTop', {
        value: (index / Math.max(1, count - 1)) * 1000,
      });
    });
    view.measureMarkers(state.markers.map((marker) => marker.element));
    view.render();
    return {
      view,
      state,
      viewport,
      bar: bar!,
      track: track!,
      trackContent: trackContent!,
      handle: handle!,
      onResize,
    };
  }

  return fixture;
}

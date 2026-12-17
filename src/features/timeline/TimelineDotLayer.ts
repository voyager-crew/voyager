import type { TimelineStyle } from '@/core/types/common';

import type { TimelineHierarchyGeometry } from './TimelineHierarchyGeometry';
import { getTimelineSpringProfile } from './TimelineNavigation';
import type { AnnotationRail } from './annotationPlacement';
import { denseMarkerLayout, rulerWaveTick } from './denseMarkerLayout';
import type { DotElement, TimelineMarker } from './types';

/** Owns measured marker positions, keyed dot rendering and the runner lifetime. */
export class TimelineDotLayer {
  private runnerRing: HTMLElement | null = null;

  private runnerAnimationGeneration = 0;

  contentHeight = 0;

  yPositions: number[] = [];
  private visibleIndices: number[] = [];
  private hiddenIndices = new Set<number>();
  private compactOffsets: number[] | null = null;

  markerTops: number[] = [];

  private visibleRange: { start: number; end: number } = { start: 0, end: -1 };

  private usePixelTop = false;

  private _cssVarTopSupported: boolean | null = null;
  private cachedTrackPadding: number | null = null;
  private rulerWaveApplied = false;
  private readonly dots = new Map<string, DotElement>();
  private normalizedPositions: number[] = [];
  private destroyed = false;
  private runnerRaf: number | null = null;
  private bar: HTMLElement | null = null;
  private track: HTMLElement | null = null;
  private content: HTMLElement | null = null;
  constructor(
    private readonly getMarkers: () => TimelineMarker[],
    private readonly geometry: TimelineHierarchyGeometry,
    private readonly options: {
      getStyle: () => TimelineStyle;
      getViewport: () => HTMLElement | null;
      getActiveId: () => string | null;
    },
  ) {}
  measureMarkerTops(elements: HTMLElement[]): void {
    this.markerTops = this.computeElementTopsInScrollContainer(elements);
  }

  private computeElementTopsInScrollContainer(elements: HTMLElement[]): number[] {
    if (!this.scrollContainer || elements.length === 0) return [];

    const containerRect = this.scrollContainer.getBoundingClientRect();
    const scrollTop = this.scrollContainer.scrollTop;

    const first = elements[0];
    const firstOffsetParent = first.offsetParent;
    const firstOffsetTop = first.offsetTop;
    const firstTop = first.getBoundingClientRect().top - containerRect.top + scrollTop;

    const sameOffsetParent =
      firstOffsetParent !== null && elements.every((el) => el.offsetParent === firstOffsetParent);

    const tops = elements.map((el) => {
      if (sameOffsetParent) {
        return firstTop + (el.offsetTop - firstOffsetTop);
      }
      return el.getBoundingClientRect().top - containerRect.top + scrollTop;
    });

    for (let i = 1; i < tops.length; i++) {
      if (tops[i] < tops[i - 1]) return [];
    }

    return tops;
  }

  mount(bar: HTMLElement, track: HTMLElement, content: HTMLElement): void {
    this.bar = bar;
    this.track = track;
    this.content = content;
  }
  get padding(): number {
    return this.getTrackPadding();
  }
  private lastActive: string | null = null;

  private markActive(dot: DotElement, active: boolean): void {
    dot.classList.toggle('active', active);
    const current = String(active);
    if (dot.getAttribute('aria-current') !== current) dot.setAttribute('aria-current', current);
  }

  updateActive(): void {
    const id = this.activeTurnId;
    if (this.lastActive === id) return;
    const previous = this.lastActive && this.dots.get(this.lastActive);
    const next = id && this.dots.get(id);
    if (previous) this.markActive(previous, false);
    if (next) this.markActive(next, true);
    this.lastActive = id;
  }
  destroy(): void {
    this.destroyed = true;
    if (this.runnerRaf !== null) cancelAnimationFrame(this.runnerRaf);
    this.dots.clear();
    this.bar = null;
    this.track = null;
    this.content = null;
  }

  private get markers() {
    return this.getMarkers();
  }
  private get scrollContainer() {
    return this.options.getViewport();
  }
  private get activeTurnId() {
    return this.options.getActiveId();
  }
  private getActiveIndex() {
    return this.markers.findIndex((marker) => marker.id === this.activeTurnId);
  }

  private getCSSVarNumber(cs: CSSStyleDeclaration, name: string, fallback: number): number {
    const v = cs.getPropertyValue(name).trim();
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }

  private refreshLayoutVars(): { pad: number; minGap: number } {
    if (!this.bar) return { pad: 12, minGap: 12 };
    const cs = getComputedStyle(this.bar);
    const pad = this.getCSSVarNumber(cs, '--timeline-track-padding', 12);
    const minGap = this.getCSSVarNumber(cs, '--timeline-min-gap', 12);
    this.cachedTrackPadding = pad;
    return { pad, minGap };
  }

  private getTrackPadding(): number {
    if (this.cachedTrackPadding !== null) return this.cachedTrackPadding;
    return this.refreshLayoutVars().pad;
  }

  private detectCssVarTopSupport(pad: number, usableC: number): boolean {
    try {
      const test = document.createElement('button');
      test.className = 'timeline-dot';
      test.style.visibility = 'hidden';
      test.setAttribute('aria-hidden', 'true');
      test.style.setProperty('--n', '0.5');
      this.content!.appendChild(test);
      const cs = getComputedStyle(test);
      const px = parseFloat(cs.top || '');
      test.remove();
      const expected = pad + 0.5 * usableC;
      return Number.isFinite(px) && Math.abs(px - expected) <= 2;
    } catch {
      return false;
    }
  }

  layout(): void {
    if (!this.bar || !this.content) return;
    const H = this.bar.clientHeight || 0;
    const { pad, minGap } = this.refreshLayoutVars();
    const N = this.markers.length;
    this.hiddenIndices = this.geometry.getHiddenMarkerIndices();
    const visibleCount = N - this.hiddenIndices.size;
    const desired = Math.max(
      H,
      visibleCount > 0 ? 2 * pad + Math.max(0, visibleCount - 1) * minGap : H,
    );
    this.contentHeight = Math.ceil(desired);
    this.content.style.height = `${this.contentHeight}px`;

    const usableC = Math.max(1, this.contentHeight - 2 * pad);
    const { desiredY, visible } = this.geometry.calculateCollapsedPositions(
      this.hiddenIndices,
      pad,
      usableC,
      minGap,
    );
    this.yPositions = desiredY;
    this.visibleIndices = visible;
    this.normalizedPositions = desiredY.map((top) =>
      top < 0 ? -1 : Math.max(0, Math.min(1, (top - pad) / usableC)),
    );
    if (this._cssVarTopSupported === null) {
      this._cssVarTopSupported = this.detectCssVarTopSupport(pad, usableC);
      this.usePixelTop = !this._cssVarTopSupported;
    }
  }

  private ensureRunnerRing(): void {
    if (!this.content) return;
    if (!this.runnerRing) {
      const ring = document.createElement('div');
      ring.className = 'timeline-runner-ring';
      Object.assign(ring.style, {
        position: 'absolute',
        left: '50%',
        top: '0',
        width: '20px',
        height: '20px',
        transform: 'translate3d(-50%, -10px, 0)',
        borderRadius: '9999px',
        boxShadow: '0 0 0 2px var(--timeline-dot-active-color), 0 0 12px rgba(59,130,246,.45)',
        background: 'transparent',
        pointerEvents: 'none',
        zIndex: '4',
        opacity: '0',
        transition: 'opacity 120ms ease',
        willChange: 'transform, opacity',
      } as CSSStyleDeclaration);
      this.content.appendChild(ring);
      this.runnerRing = ring;
    }
  }

  startRunner(fromIdx: number, toIdx: number, duration: number): void {
    this.ensureRunnerRing();
    if (!this.runnerRing) return;
    if (this.runnerRaf !== null) cancelAnimationFrame(this.runnerRaf);
    const animationGeneration = ++this.runnerAnimationGeneration;
    const y1 = Math.round(this.yPositions[fromIdx]);
    const y2 = Math.round(this.yPositions[toIdx]);
    const spring = getTimelineSpringProfile();
    const t0 =
      typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    this.runnerRing.style.opacity = '1';
    const animate = () => {
      if (this.destroyed || animationGeneration !== this.runnerAnimationGeneration) {
        return;
      }
      const now =
        typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      const t = Math.min(1, (now - t0) / Math.max(1, duration));
      let eased: number;
      if (spring === 'snappy') eased = Math.min(1, t + 0.08 * Math.sin(t * 8));
      else if (spring === 'gentle') eased = t * t * (3 - 2 * t);
      else eased = t * t * (3 - 2 * t) * 0.85 + t * 0.15;
      const y = Math.round(y1 + (y2 - y1) * eased);
      if (this.runnerRing) {
        this.runnerRing.style.transform = `translate3d(-50%, ${y - 10}px, 0)`;
      }
      if (t < 1) {
        this.runnerRaf = requestAnimationFrame(animate);
      } else {
        if (this.runnerRing) {
          this.runnerRing.style.opacity = '0';
        }
      }
    };
    animate();
  }

  private bound(
    positions: readonly number[],
    y: number,
    edge: 'start' | 'end',
    indices?: readonly number[],
  ): number {
    let lo = 0;
    let hi = indices?.length ?? positions.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const position = positions[indices ? indices[mid] : mid];
      if (position < y || (edge === 'end' && position === y)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private getRulerFocusIndex(): number {
    if (
      !this.scrollContainer ||
      this.markerTops.length !== this.markers.length ||
      this.markerTops.length === 0
    ) {
      return Math.max(0, this.getActiveIndex());
    }

    const focusTop =
      this.scrollContainer.scrollTop + Math.max(0, this.scrollContainer.clientHeight) * 0.45;
    const upperIndex = this.bound(this.markerTops, focusTop, 'start');
    if (upperIndex <= 0) return 0;
    if (upperIndex >= this.markerTops.length) return this.markerTops.length - 1;

    const lowerIndex = upperIndex - 1;
    const lowerTop = this.markerTops[lowerIndex];
    const upperTop = this.markerTops[upperIndex];
    const progress = Math.max(
      0,
      Math.min(1, (focusTop - lowerTop) / Math.max(1, upperTop - lowerTop)),
    );
    return lowerIndex + progress;
  }

  /** Smooth Gaussian crest that travels through the ruler as the page scrolls. */
  private updateRulerWave(): void {
    if (this.options.getStyle() !== 'ruler') {
      if (!this.rulerWaveApplied) return;
      this.rulerWaveApplied = false;
      for (const dot of this.dots.values()) {
        dot.style.removeProperty('--gv-timeline-ruler-scale');
        dot.style.removeProperty('--gv-timeline-ruler-opacity');
      }
      return;
    }

    this.rulerWaveApplied = true;
    const focusIndex = this.getRulerFocusIndex();
    for (const index of this.visibleIndices) {
      const marker = this.markers[index];
      if (!marker) continue;
      const dot = this.dots.get(marker.id);
      if (!dot) continue;
      const { scale, opacity } = rulerWaveTick(Math.abs(index - focusIndex));
      const scaleStr = scale.toFixed(3);
      const opacityStr = opacity.toFixed(3);
      if (dot.style.getPropertyValue('--gv-timeline-ruler-scale') !== scaleStr) {
        dot.style.setProperty('--gv-timeline-ruler-scale', scaleStr);
      }
      if (dot.style.getPropertyValue('--gv-timeline-ruler-opacity') !== opacityStr) {
        dot.style.setProperty('--gv-timeline-ruler-opacity', opacityStr);
      }
    }
  }

  /** Share the exact placement used for the rendered dots with the annotation layer. */
  railLayout(): AnnotationRail & { dense: boolean } {
    const offsets = this.compactOffsets;
    let positions = this.yPositions;
    if (offsets) {
      positions = new Array<number>(this.markers.length).fill(0);
      for (const [rank, index] of this.visibleIndices.entries()) positions[index] = offsets[rank];
    }
    return {
      dense: !!offsets,
      hidden: this.hiddenIndices,
      markerIds: this.markers.map((marker) => marker.id),
      markerTops: this.markerTops,
      positions,
    };
  }

  private applyDotPosition(dot: DotElement, index: number, compactOffset?: number): void {
    if (compactOffset !== undefined) {
      const offset = compactOffset;
      const operator = offset < 0 ? '-' : '+';
      dot.style.top = `calc(50% ${operator} ${Math.abs(offset)}px)`;
      dot.style.setProperty('--timeline-compact-offset', `${offset}px`);
      return;
    }

    dot.style.removeProperty('--timeline-compact-offset');
    dot.style.setProperty('--n', String(this.normalizedPositions[index] || 0));
    if (this.usePixelTop) {
      dot.style.top = `${Math.round(this.yPositions[index])}px`;
    } else {
      dot.style.removeProperty('top');
    }
  }
  render(reason: 'refresh' | 'scroll' = 'refresh'): void {
    if (!this.bar || !this.track || !this.content) return;
    const style = this.options.getStyle();
    const dense = style !== 'dots';
    const scrolling = reason === 'scroll';
    if (scrolling && dense) return this.updateRulerWave();
    const top = this.track.scrollTop;
    const height = this.track.clientHeight;
    const buffer = Math.max(100, height);
    const start = dense
      ? 0
      : this.bound(this.yPositions, top - buffer, 'start', this.visibleIndices);
    const end = dense
      ? this.visibleIndices.length - 1
      : this.bound(this.yPositions, top + height + buffer, 'end', this.visibleIndices) - 1;
    if (scrolling && start === this.visibleRange.start && end === this.visibleRange.end) return;
    if (!scrolling) {
      const layout = dense
        ? denseMarkerLayout(
            this.visibleIndices.length,
            style,
            height ? Math.max(1, height - 2 * this.getTrackPadding()) : undefined,
          )
        : null;
      this.compactOffsets = layout?.offsets ?? null;
      if (layout && style === 'ruler') {
        this.content.style.setProperty('--gv-timeline-ruler-gap', `${layout.gap}px`);
      } else {
        this.content.style.removeProperty('--gv-timeline-ruler-gap');
      }
    }
    const active = this.activeTurnId;
    if (!scrolling) this.lastActive = active;
    const visibleIds = new Set<string>();
    const orderedDots: DotElement[] = [];
    for (let rank = start; rank <= end; rank++) {
      const index = this.visibleIndices[rank];
      const marker = this.markers[index];
      if (!marker) continue;
      visibleIds.add(marker.id);
      let dot = this.dots.get(marker.id);
      if (scrolling && dot) {
        orderedDots.push(dot);
        continue;
      }
      if (!dot) {
        dot = document.createElement('button') as DotElement;
        dot.className = 'timeline-dot';
        dot.dataset.targetTurnId = marker.id;
        dot.setAttribute('tabindex', '0');
        dot.setAttribute('aria-describedby', 'gemini-timeline-tooltip');
        this.dots.set(marker.id, dot);
      }
      const indexStr = String(index);
      if (dot.dataset.markerIndex !== indexStr) dot.dataset.markerIndex = indexStr;
      if (dot.getAttribute('aria-label') !== marker.summary) {
        dot.setAttribute('aria-label', marker.summary);
      }
      this.applyDotPosition(dot, index, this.compactOffsets?.[rank]);
      const collapsed = this.geometry.isMarkerCollapsed(marker.id);
      this.markActive(dot, marker.id === active);
      if (dot.classList.contains('starred') !== marker.starred) {
        dot.classList.toggle('starred', marker.starred);
      }
      if (dot.classList.contains('collapsed') !== collapsed) {
        dot.classList.toggle('collapsed', collapsed);
      }
      const pressedStr = String(marker.starred);
      if (dot.getAttribute('aria-pressed') !== pressedStr) {
        dot.setAttribute('aria-pressed', pressedStr);
      }
      const expandedStr = String(!collapsed);
      if (dot.getAttribute('aria-expanded') !== expandedStr) {
        dot.setAttribute('aria-expanded', expandedStr);
      }
      const levelStr = String(this.geometry.getMarkerLevel(marker.id));
      if (dot.dataset.level !== levelStr) dot.dataset.level = levelStr;
      orderedDots.push(dot);
    }
    for (const [id, dot] of this.dots) {
      if (visibleIds.has(id)) continue;
      dot.remove();
      this.dots.delete(id);
    }
    // Prepending history must preserve keyboard order without detaching already ordered focused dots.
    let nextNode: Element | null = this.content.querySelector('.timeline-dot');
    for (const dot of orderedDots) {
      if (dot === nextNode) nextNode = dot.nextElementSibling;
      else this.content.insertBefore(dot, nextNode);
    }
    this.visibleRange = { start, end };
    this.updateRulerWave();
  }
}

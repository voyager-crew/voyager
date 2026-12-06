import type { TimelineStyle } from '@/core/types/common';

import type { DotElement } from './types';

export interface TimelineTooltipContent {
  text: string;
  summary: string;
  assistantSummary: string;
  starred: boolean;
  /** Formatted send time, when the site records one. */
  timestamp?: string | null;
}

interface TimelineTooltipOptions {
  getContext(): { style: TimelineStyle; previewOpen: boolean };
  getContent(dot: DotElement): TimelineTooltipContent;
}

interface TooltipMetrics {
  lineH: number;
  padY: number;
  borderW: number;
  gap: number;
  maxW: number;
}

const MAX_TRUNCATE_CACHE = 48;

/** Owns preview placement and pending visibility work so hidden tooltips cannot revive. */
export class TimelineTooltip {
  private element: HTMLElement | null;
  private measureEl: HTMLElement | null;
  private readonly tooltipShowDelay = 250;
  private readonly tooltipHideDelay = 100;
  private tooltipHideTimer: number | null = null;
  private tooltipShowTimer: number | null = null;
  private tooltipPendingDot: DotElement | null = null;
  private tooltipDotId: string | null = null;
  private showRafId: number | null = null;
  private readonly truncateCache = new Map<string, { text: string; height: number }>();

  constructor(
    private readonly bar: HTMLElement,
    private readonly options: TimelineTooltipOptions,
  ) {
    const tip = document.createElement('div');
    tip.className = 'timeline-tooltip';
    tip.id = 'gemini-timeline-tooltip';
    tip.setAttribute('role', 'tooltip');
    tip.setAttribute('dir', 'auto');
    document.body.appendChild(tip);
    this.element = tip;

    const measure = document.createElement('div');
    measure.setAttribute('aria-hidden', 'true');
    measure.setAttribute('dir', 'auto');
    Object.assign(measure.style, {
      position: 'fixed',
      left: '-9999px',
      top: '0',
      visibility: 'hidden',
      pointerEvents: 'none',
    });
    const style = getComputedStyle(tip);
    Object.assign(measure.style, {
      backgroundColor: style.backgroundColor,
      color: style.color,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      padding: style.padding,
      border: style.border,
      borderRadius: style.borderRadius,
      whiteSpace: 'pre-line',
      wordBreak: 'break-word',
      maxWidth: 'none',
      display: 'block',
    });
    document.body.appendChild(measure);
    this.measureEl = measure;
  }

  refreshCurrent(): void {
    if (!this.element?.classList.contains('visible')) return;
    const dot = this.bar.querySelector<DotElement>('.timeline-dot:hover, .timeline-dot:focus');
    if (dot) this.refresh(dot);
  }

  destroy(): void {
    this.cancelPending();
    if (this.tooltipHideTimer !== null) clearTimeout(this.tooltipHideTimer);
    this.tooltipHideTimer = null;
    if (this.showRafId !== null) cancelAnimationFrame(this.showRafId);
    this.showRafId = null;
    this.element?.remove();
    this.measureEl?.remove();
    this.element = null;
    this.measureEl = null;
    this.truncateCache.clear();
  }

  private parseCSSVarNumber(cs: CSSStyleDeclaration, name: string, fallback: number): number {
    const v = cs.getPropertyValue(name).trim();
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }

  private readMetrics(el: Element): TooltipMetrics {
    const cs = getComputedStyle(el);
    const arrowOut = this.parseCSSVarNumber(cs, '--timeline-tooltip-arrow-outside', 6);
    const baseGap = this.parseCSSVarNumber(cs, '--timeline-tooltip-gap-visual', 12);
    const boxGap = this.parseCSSVarNumber(cs, '--timeline-tooltip-gap-box', 8);
    return {
      lineH: this.parseCSSVarNumber(cs, '--timeline-tooltip-lh', 18),
      padY: this.parseCSSVarNumber(cs, '--timeline-tooltip-pad-y', 10),
      borderW: this.parseCSSVarNumber(cs, '--timeline-tooltip-border-w', 1),
      gap: baseGap + Math.max(0, arrowOut) + Math.max(0, boxGap),
      maxW: this.parseCSSVarNumber(cs, '--timeline-tooltip-max', 288),
    };
  }

  private truncateToThreeLines(
    text: string,
    targetWidth: number,
    metrics: TooltipMetrics,
  ): { text: string; height: number } {
    if (!this.measureEl || !this.element) return { text, height: 0 };
    const maxH = Math.round(3 * metrics.lineH + 2 * metrics.padY + 2 * metrics.borderW);
    const ell = '…';
    const widthPx = Math.max(0, Math.floor(targetWidth));
    const normalized = String(text || '')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .trim();
    const cacheKey = `${widthPx}\u0000${maxH}\u0000${normalized}`;
    const cached = this.truncateCache.get(cacheKey);
    if (cached) return cached;

    const el = this.measureEl;
    el.style.width = `${widthPx}px`;
    el.textContent = normalized;
    let h = el.offsetHeight;
    let result: { text: string; height: number };
    if (h <= maxH) {
      result = { text: el.textContent, height: h };
    } else {
      const raw = el.textContent;
      let lo = 0;
      let hi = raw.length;
      let ans = 0;
      // Narrow initial binary-search range with a linear height estimate.
      const est = Math.min(raw.length - 1, Math.max(1, Math.floor((raw.length * maxH) / h)));
      el.textContent = raw.slice(0, est).trimEnd() + ell;
      if (el.offsetHeight <= maxH) {
        ans = est;
        lo = est + 1;
      } else {
        hi = est - 1;
      }
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        el.textContent = raw.slice(0, mid).trimEnd() + ell;
        h = el.offsetHeight;
        if (h <= maxH) {
          ans = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      const out = ans >= raw.length ? raw : raw.slice(0, ans).trimEnd() + ell;
      el.textContent = out;
      h = el.offsetHeight;
      result = { text: out, height: Math.min(h, maxH) };
    }
    if (result.height > 0) {
      if (this.truncateCache.size >= MAX_TRUNCATE_CACHE) {
        const oldest = this.truncateCache.keys().next().value;
        if (oldest !== undefined) this.truncateCache.delete(oldest);
      }
      this.truncateCache.set(cacheKey, result);
    }
    return result;
  }

  private computePlacementInfo(dot: HTMLElement): {
    placement: 'left' | 'right';
    width: number;
    dotRect: DOMRect;
    metrics: TooltipMetrics;
  } {
    const tip = this.element || document.body;
    const dotRect = dot.getBoundingClientRect();
    const vw = window.innerWidth;
    const metrics = this.readMetrics(tip);
    const { gap, maxW } = metrics;
    const viewportPad = 8;
    const minW = 160;
    const leftAvail = Math.max(0, dotRect.left - gap - viewportPad);
    const rightAvail = Math.max(0, vw - dotRect.right - gap - viewportPad);
    let placement: 'left' | 'right' = rightAvail > leftAvail ? 'right' : 'left';
    let avail = placement === 'right' ? rightAvail : leftAvail;
    const tiers =
      this.options.getContext().style === 'ruler'
        ? [320, 280, 240, 200, 160]
        : [280, 240, 200, 160];
    const hardMax = Math.max(minW, Math.min(maxW, Math.floor(avail)));
    let width = tiers.find((t) => t <= hardMax) || Math.max(minW, Math.min(hardMax, 160));
    if (width < minW && placement === 'left' && rightAvail > leftAvail) {
      placement = 'right';
      avail = rightAvail;
      const hardMax2 = Math.max(minW, Math.min(maxW, Math.floor(avail)));
      width = tiers.find((t) => t <= hardMax2) || Math.max(120, Math.min(hardMax2, minW));
    } else if (width < minW && placement === 'right' && leftAvail >= rightAvail) {
      placement = 'left';
      avail = leftAvail;
      const hardMax2 = Math.max(minW, Math.min(maxW, Math.floor(avail)));
      width = tiers.find((t) => t <= hardMax2) || Math.max(120, Math.min(hardMax2, minW));
    }
    width = Math.max(120, Math.min(width, maxW));
    return { placement, width, dotRect, metrics };
  }

  show(dot: DotElement): void {
    if (!this.element) return;
    if (this.options.getContext().previewOpen) return;
    this.cancelPending();
    if (this.tooltipHideTimer) {
      clearTimeout(this.tooltipHideTimer);
      this.tooltipHideTimer = null;
    }
    const tip = this.element;
    tip.setAttribute('dir', 'auto');
    tip.classList.toggle('gv-timeline-ruler-tooltip', this.options.getContext().style === 'ruler');
    const dotId = dot.dataset.targetTurnId || '';
    if (tip.classList.contains('visible') && this.tooltipDotId === dotId) {
      this.refresh(dot);
      return;
    }
    this.tooltipDotId = dotId;
    tip.classList.remove('visible');
    const p = this.computePlacementInfo(dot);
    const height = this.renderTooltipContent(dot, p.width, p.metrics);
    this.placeTooltipAt(p.dotRect, p.placement, p.width, height, p.metrics.gap);
    tip.setAttribute('aria-hidden', 'false');
    if (this.showRafId !== null) {
      cancelAnimationFrame(this.showRafId);
      this.showRafId = null;
    }
    this.showRafId = requestAnimationFrame(() => {
      this.showRafId = null;
      tip.classList.add('visible');
    });
  }

  schedule(dot: DotElement): void {
    if (!this.element) return;
    if (this.options.getContext().previewOpen) return;

    // Ruler ticks are a dense, precision-hover control. Delaying their preview
    // makes a successful hit feel missed, so only the roomier node style keeps
    // the hover-intent guard.
    if (this.options.getContext().style === 'ruler') {
      this.show(dot);
      return;
    }

    const dotId = dot.dataset.targetTurnId || '';
    if (this.element.classList.contains('visible') && this.tooltipDotId === dotId) {
      this.show(dot);
      return;
    }

    if (this.tooltipShowTimer !== null && this.tooltipPendingDot === dot) return;

    this.cancelPending();
    this.tooltipPendingDot = dot;
    this.tooltipShowTimer = window.setTimeout(() => {
      const pendingDot = this.tooltipPendingDot;
      this.tooltipShowTimer = null;
      this.tooltipPendingDot = null;

      if (!pendingDot?.isConnected) return;
      this.show(pendingDot);
    }, this.tooltipShowDelay);
  }

  cancelPending(): void {
    if (this.tooltipShowTimer !== null) {
      clearTimeout(this.tooltipShowTimer);
      this.tooltipShowTimer = null;
    }
    this.tooltipPendingDot = null;
  }

  private placeTooltipAt(
    dotRect: DOMRect,
    placement: 'left' | 'right',
    width: number,
    height: number,
    gap: number,
  ): void {
    if (!this.element) return;
    const tip = this.element;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const viewportPad = 8;
    let left: number;
    if (placement === 'left') {
      left = Math.round(dotRect.left - gap - width);
      if (left < viewportPad) {
        const altLeft = Math.round(dotRect.right + gap);
        if (altLeft + width <= vw - viewportPad) {
          placement = 'right';
          left = altLeft;
        } else {
          const fitWidth = Math.max(120, vw - viewportPad - altLeft);
          left = altLeft;
          width = fitWidth;
        }
      }
    } else {
      left = Math.round(dotRect.right + gap);
      if (left + width > vw - viewportPad) {
        const altLeft = Math.round(dotRect.left - gap - width);
        if (altLeft >= viewportPad) {
          placement = 'left';
          left = altLeft;
        } else {
          const fitWidth = Math.max(120, vw - viewportPad - left);
          width = fitWidth;
        }
      }
    }
    // Set width first, let height auto-size to text
    tip.style.width = `${Math.floor(width)}px`;
    // If height not provided, measure after width + content set
    const autoH = !height || height <= 0 ? tip.offsetHeight : height;
    let top = Math.round(dotRect.top + dotRect.height / 2 - autoH / 2);
    top = Math.max(viewportPad, Math.min(vh - autoH - viewportPad, top));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    tip.setAttribute('data-placement', placement);
  }

  refresh(dot: DotElement): void {
    if (!this.element) return;
    const tip = this.element;
    tip.setAttribute('dir', 'auto');
    if (!tip.classList.contains('visible')) return;
    tip.classList.toggle('gv-timeline-ruler-tooltip', this.options.getContext().style === 'ruler');
    const p = this.computePlacementInfo(dot);
    const height = this.renderTooltipContent(dot, p.width, p.metrics);
    this.placeTooltipAt(p.dotRect, p.placement, p.width, height, p.metrics.gap);
  }

  private renderTooltipContent(dot: DotElement, width: number, metrics: TooltipMetrics): number {
    const tip = this.element;
    if (!tip) return 0;

    const content = this.options.getContent(dot);
    if (this.options.getContext().style !== 'ruler') {
      tip.removeAttribute('aria-label');
      const fullText = content.text;
      const layout = this.truncateToThreeLines(fullText, width, metrics);
      tip.textContent = layout.text;
      return layout.height;
    }

    const id = dot.dataset.targetTurnId || '';
    const userText = content.summary || (dot.getAttribute('aria-label') || '').trim();
    const prompt = document.createElement('div');
    prompt.className = 'gv-timeline-ruler-prompt';
    prompt.setAttribute('dir', 'auto');
    prompt.textContent = id && content.starred ? `★ ${userText}` : userText;

    const children: HTMLElement[] = [];
    const timestamp = content.timestamp?.trim() ?? '';
    // The node style prefixes the time to its text; the ruler card must carry it too, or it is lost here.
    if (timestamp) {
      const time = document.createElement('div');
      time.className = 'gv-timeline-ruler-time';
      time.textContent = timestamp;
      children.push(time);
    }
    children.push(prompt);
    const assistantText = content.assistantSummary.trim();
    if (assistantText) {
      const response = document.createElement('div');
      response.className = 'gv-timeline-ruler-response';
      response.setAttribute('dir', 'auto');
      response.textContent = assistantText;
      children.push(response);
    }

    tip.replaceChildren(...children);
    tip.setAttribute(
      'aria-label',
      [timestamp, prompt.textContent, assistantText].filter(Boolean).join('\n'),
    );
    tip.style.width = `${Math.floor(width)}px`;
    return tip.offsetHeight || (assistantText ? 70 : 42);
  }

  hide(immediate = false): void {
    if (!this.element) return;
    this.cancelPending();
    if (this.showRafId !== null) cancelAnimationFrame(this.showRafId);
    this.showRafId = null;
    if (this.tooltipHideTimer !== null) clearTimeout(this.tooltipHideTimer);
    this.tooltipHideTimer = null;
    const doHide = () => {
      this.element!.classList.remove('visible');
      this.element!.setAttribute('aria-hidden', 'true');
      this.tooltipDotId = null;
      this.tooltipHideTimer = null;
    };
    if (immediate) return doHide();
    this.tooltipHideTimer = window.setTimeout(doHide, this.tooltipHideDelay);
  }
}

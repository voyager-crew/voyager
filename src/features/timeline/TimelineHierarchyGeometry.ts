import type { MarkerLevel, TimelineMarker } from './types';

/** Collapse geometry shared by every conversation adapter. */
export class TimelineHierarchyGeometry {
  markerLevelEnabled = false;
  constructor(
    private readonly getMarkers: () => TimelineMarker[],
    private readonly readMarkerLevel: (id: string) => MarkerLevel,
    private readonly readMarkerCollapsed: (id: string) => boolean,
  ) {}
  private get markers(): TimelineMarker[] {
    return this.getMarkers();
  }
  // Saved levels outlive the switch; while it is off the rail must look flat, not keep shapes,
  // collapse rings or shifted positions the user can no longer edit.
  getMarkerLevel(id: string): MarkerLevel {
    return this.markerLevelEnabled ? this.readMarkerLevel(id) : 1;
  }
  isMarkerCollapsed(id: string): boolean {
    return this.markerLevelEnabled && this.readMarkerCollapsed(id);
  }
  getHiddenMarkerIndices(): Set<number> {
    const hidden = new Set<number>();
    if (!this.markerLevelEnabled) return hidden;

    let collapsed: MarkerLevel | null = null;
    for (const [index, marker] of this.markers.entries()) {
      const level = this.getMarkerLevel(marker.id);
      if (collapsed !== null && level > collapsed) hidden.add(index);
      else collapsed = this.isMarkerCollapsed(marker.id) ? level : null;
    }
    return hidden;
  }
  private calculateEffectiveBaseN(markerIndex: number): number {
    const marker = this.markers[markerIndex];
    if (!marker) return 0;

    const baseN = marker.baseN;

    // If this marker is not collapsed, just return its baseN
    if (!this.isMarkerCollapsed(marker.id)) {
      return baseN;
    }

    // Find the range of hidden children
    const level = this.getMarkerLevel(marker.id);
    let childContribution = 0;

    for (let j = markerIndex + 1; j < this.markers.length; j++) {
      const nextMarker = this.markers[j];
      const nextLevel = this.getMarkerLevel(nextMarker.id);

      // Stop when we reach a marker of same or higher level
      if (nextLevel <= level) {
        break;
      }

      // Add half of child's contribution based on level difference
      const childBaseN = nextMarker.baseN;
      const prevBaseN = j > 0 ? this.markers[j - 1].baseN : 0;
      const childLength = childBaseN - prevBaseN;
      const levelDiff = nextLevel - level;
      childContribution += childLength * Math.pow(0.5, levelDiff);
    }

    return baseN + childContribution;
  }
  /** Keep marker-indexed coordinates for navigation and annotations. Only
   * visible entries participate in spacing or in the rail's binary search. */
  calculateCollapsedPositions(hidden: ReadonlySet<number>, pad: number, span: number, gap = 0) {
    const count = this.markers.length;
    const desiredY = new Array<number>(count).fill(-1);
    const effectiveBaseNs = new Array<number>(count).fill(0);
    const visible: number[] = [];
    let min = Infinity;
    let max = -Infinity;
    for (let index = 0; index < count; index++) {
      if (hidden.has(index)) continue;
      const base = this.calculateEffectiveBaseN(index);
      effectiveBaseNs[index] = base;
      min = Math.min(min, base);
      max = Math.max(max, base);
      visible.push(index);
    }

    // Reserve enough room for the remaining dots. This also enforces an
    // ordered result when a host temporarily gives two turns the same top.
    let floor = pad;
    for (const [rank, index] of visible.entries()) {
      const n =
        max > min
          ? (effectiveBaseNs[index] - min) / (max - min)
          : rank / Math.max(1, visible.length - 1);
      const ceiling = pad + span - (visible.length - rank - 1) * gap;
      const top = Math.max(floor, Math.min(ceiling, pad + n * span));
      desiredY[index] = top;
      floor = top + gap;
    }
    return { desiredY, effectiveBaseNs, visible };
  }
  /**
   * Check if a marker can be collapsed (has lower-level children)
   */
  canCollapseMarker(turnId: string): boolean {
    const markerIndex = this.markers.findIndex((m) => m.id === turnId);
    if (markerIndex < 0 || markerIndex >= this.markers.length - 1) return false;

    const level = this.getMarkerLevel(turnId);

    const nextMarker = this.markers[markerIndex + 1];
    if (!nextMarker) return false;

    const nextLevel = this.getMarkerLevel(nextMarker.id);
    return nextLevel > level;
  }
}

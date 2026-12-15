const COMPACT_GAP_PX = 8;
const RULER_GAP_PX = 12;
const UNMEASURED_SPAN_PX = 160;

/**
 * Compact is one preview trigger. Each ruler tick is a separate button, so give
 * it a taller row when space permits. Use the measured span even on short rails
 * where the 160px fallback would clip the first and last turns.
 */
export function denseMarkerLayout(
  count: number,
  style: 'compact' | 'ruler',
  availablePx = UNMEASURED_SPAN_PX,
) {
  const row = style === 'ruler' ? RULER_GAP_PX : COMPACT_GAP_PX;
  const gap = count > 1 ? Math.min(row, availablePx / (count - 1)) : row;
  const center = (count - 1) / 2;
  const offsets = Array.from({ length: count }, (_, rank) => (rank - center) * gap);
  return { gap, offsets };
}

const RULER_WAVE_SIGMA = 1.2;
const RULER_RESTING_SCALE = 0.29;
const RULER_QUIET_OPACITY = 0.42;
const RULER_CREST_OPACITY_GAIN = 0.5;

/**
 * The ruler's Gaussian crest: ticks `distance` markers from the reading position
 * grow from a resting scale and quiet opacity toward full size.
 */
export function rulerWaveTick(distance: number): { scale: number; opacity: number } {
  const crest = Math.exp(-(distance * distance) / (2 * RULER_WAVE_SIGMA * RULER_WAVE_SIGMA));
  return {
    scale: RULER_RESTING_SCALE + (1 - RULER_RESTING_SCALE) * crest,
    opacity: RULER_QUIET_OPACITY + RULER_CREST_OPACITY_GAIN * crest,
  };
}

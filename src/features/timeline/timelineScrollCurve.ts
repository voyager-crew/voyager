type TimelineSpringProfile = 'ios' | 'snappy' | 'gentle';

export function getTimelineSpringProfile(): TimelineSpringProfile {
  try {
    const value = localStorage.getItem('geminiTimelineSpring');
    if (value === 'snappy' || value === 'gentle') return value;
  } catch {}
  return 'ios';
}

export function easeScroll(
  t: number,
  start: number,
  distance: number,
  duration: number,
  spring: TimelineSpringProfile,
): number {
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  const progress = clamp(t / duration);
  if (spring === 'snappy') {
    const overshoot = 1.15;
    const value = progress < 0.6 ? progress / 0.6 : 1 + (0.6 - progress) * 0.15;
    return start + distance * clamp(value * overshoot - (overshoot - 1));
  }
  if (spring === 'gentle') {
    return (
      start +
      distance *
        (progress < 0.5
          ? 4 * progress * progress * progress
          : 1 - Math.pow(-2 * progress + 2, 3) / 2)
    );
  }
  const smooth = progress * progress * (3 - 2 * progress);
  const shaped = (Math.pow(progress, 0.42) + Math.pow(progress, 0.58)) * 0.075 + smooth * 0.85;
  return start + distance * clamp(shaped);
}

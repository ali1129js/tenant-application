/** The ring is drawn as one circle: radius 45 in a 100 x 100 box, with room for a thick stroke. */
export const RING_RADIUS = 45;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** How much of the outline is left empty for a percentage. Out-of-range values are clamped to 0 to 100. */
export function ringOffset(percent: number): number {
  const clamped = Math.min(100, Math.max(0, percent));
  return RING_CIRCUMFERENCE * (1 - clamped / 100);
}

// The add-to-cart motion as pure math (shop-page spec "Add-to-cart motion", prototype variant D):
// a thumbnail flies from the perfume's image to the cart control on a quadratic curve that bows
// upward. Everything is computed from live screen positions, so right-to-left and phones need no
// special case, and only transform and opacity are ever animated.

export const FLIGHT_MS = 720;
export const FLIGHT_SIZE = 72;
/** The thumbnail shrinks to about a quarter of its size and fades over the last tenth. */
export const FLIGHT_END_SCALE = 0.25;
export const FLIGHT_FADE_FROM = 0.9;
export const BELL_MS = 680;
export const BELL_DEGREES = 14;
export const SPARKLE_COUNT = 8;
export const SPARKLE_MS = 560;
export const SPARKLE_DISTANCE = 26;
export const ROLL_MS = 260;
/** The brief colour ring of the reduced-motion counter change. */
export const RING_MS = 600;

export interface Point {
  x: number;
  y: number;
}

export const center = (rect: { left: number; top: number; width: number; height: number }): Point => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });

/** Ease-in-out (cubic). */
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** How far the arc bows upward: a third of the distance, never less than 48 px. */
export const bowOf = (from: Point, to: Point) => Math.max(48, Math.hypot(to.x - from.x, to.y - from.y) / 3);

/** A point on the quadratic curve from `from` to `to` whose control point sits above their midpoint. */
export function arcPoint(from: Point, to: Point, t: number): Point {
  const control = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - bowOf(from, to) };
  const u = 1 - t;
  return { x: u * u * from.x + 2 * u * t * control.x + t * t * to.x, y: u * u * from.y + 2 * u * t * control.y + t * t * to.y };
}

export type FlightFrame = {
  /** `translate(...) scale(...)` for an element laid out at the viewport's top-left corner. */
  transform: string;
  opacity: number;
  offset: number;
};

/**
 * Keyframes for the flight: one per step, positions eased, the scale falling from 1 to the end scale
 * and the opacity leaving 1 only in the last tenth. The element is `FLIGHT_SIZE` wide, centred on the
 * point, so `translate` subtracts half its size.
 */
export function flightFrames(from: Point, to: Point, steps = 24): FlightFrame[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const progress = i / steps;
    const at = arcPoint(from, to, easeInOut(progress));
    const scale = 1 + (FLIGHT_END_SCALE - 1) * easeInOut(progress);
    const fade = progress <= FLIGHT_FADE_FROM ? 1 : 1 - (progress - FLIGHT_FADE_FROM) / (1 - FLIGHT_FADE_FROM);
    const half = FLIGHT_SIZE / 2;
    return { transform: `translate(${(at.x - half).toFixed(2)}px, ${(at.y - half).toFixed(2)}px) scale(${scale.toFixed(4)})`, opacity: Number(fade.toFixed(4)), offset: progress };
  });
}

/** A damped swing: the bell rotates out to the full angle and back with shrinking amplitude. */
export function bellFrames(degrees = BELL_DEGREES): { transform: string; offset: number }[] {
  const swings = [0, 1, -0.7, 0.45, -0.25, 0.1, 0];
  return swings.map((factor, i) => ({ transform: `rotate(${(factor * degrees).toFixed(2)}deg)`, offset: i / (swings.length - 1) }));
}

/** Where each of the burst's sparkles ends up: evenly around the control. */
export function sparkleTargets(count = SPARKLE_COUNT, distance = SPARKLE_DISTANCE): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
  });
}

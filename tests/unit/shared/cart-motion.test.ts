import { describe, expect, it } from "vitest";
import { FLIGHT_END_SCALE, FLIGHT_SIZE, SPARKLE_COUNT, arcPoint, bellFrames, bowOf, center, easeInOut, flightFrames, sparkleTargets } from "../../../shared/utils/cart-motion";

const from = { x: 200, y: 600 };
const to = { x: 1300, y: 60 };

describe("arcPoint", () => {
  it("starts at the source and ends at the target", () => {
    expect(arcPoint(from, to, 0)).toEqual(from);
    const end = arcPoint(from, to, 1);
    expect(end.x).toBeCloseTo(to.x, 6);
    expect(end.y).toBeCloseTo(to.y, 6);
  });

  it("bows upward: the midpoint sits above the straight line between the two", () => {
    const mid = arcPoint(from, to, 0.5);
    const lineY = (from.y + to.y) / 2;
    expect(mid.y).toBeLessThan(lineY);
  });

  it("bows upward even when the target is level with or below the source", () => {
    for (const end of [{ x: 900, y: 600 }, { x: 900, y: 800 }]) expect(arcPoint(from, end, 0.5).y).toBeLessThan(Math.min(from.y, end.y));
  });

  it("mirrors in right-to-left: a target on the left edge gives the mirrored path", () => {
    const ltr = arcPoint({ x: 300, y: 500 }, { x: 1100, y: 80 }, 0.4);
    const rtl = arcPoint({ x: 1440 - 300, y: 500 }, { x: 1440 - 1100, y: 80 }, 0.4);
    expect(rtl.x).toBeCloseTo(1440 - ltr.x, 6);
    expect(rtl.y).toBeCloseTo(ltr.y, 6);
  });

  it("keeps a minimum bow for a very short flight", () => {
    expect(bowOf({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(48);
    expect(bowOf({ x: 0, y: 0 }, { x: 900, y: 0 })).toBe(300);
  });
});

describe("easeInOut", () => {
  it("is 0 at 0, 1 at 1, 0.5 at the middle and monotonic", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBe(0.5);
    let last = -1;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      expect(easeInOut(t)).toBeGreaterThanOrEqual(last);
      last = easeInOut(t);
    }
  });
});

describe("flightFrames", () => {
  const frames = flightFrames(from, to, 20);
  const parse = (transform: string) => {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(transform)!;
    return { x: Number(m[1]) + FLIGHT_SIZE / 2, y: Number(m[2]) + FLIGHT_SIZE / 2, scale: Number(m[3]) };
  };

  it("starts centred on the source at full size and ends centred on the target at about a quarter", () => {
    expect(frames).toHaveLength(21);
    const first = parse(frames[0]!.transform);
    const last = parse(frames[20]!.transform);
    expect(first).toMatchObject({ x: from.x, y: from.y, scale: 1 });
    expect(last.x).toBeCloseTo(to.x, 1);
    expect(last.y).toBeCloseTo(to.y, 1);
    expect(last.scale).toBeCloseTo(FLIGHT_END_SCALE, 3);
  });

  it("stays fully opaque until the last tenth, then fades to nothing", () => {
    for (const frame of frames.filter((f) => f.offset <= 0.9)) expect(frame.opacity).toBe(1);
    expect(frames[20]!.opacity).toBe(0);
    expect(frames[19]!.opacity).toBeGreaterThan(0);
  });

  it("offsets run from 0 to 1 and uses only transform and opacity", () => {
    expect(frames[0]!.offset).toBe(0);
    expect(frames[20]!.offset).toBe(1);
    for (const frame of frames) expect(Object.keys(frame).sort()).toEqual(["offset", "opacity", "transform"]);
  });
});

describe("bell and sparkles", () => {
  it("swings to about 14 degrees, damps, and comes to rest", () => {
    const rotations = bellFrames().map((f) => Number(/rotate\((-?[\d.]+)deg\)/.exec(f.transform)![1]));
    expect(Math.max(...rotations.map(Math.abs))).toBeCloseTo(14, 5);
    expect(rotations[0]).toBe(0);
    expect(rotations.at(-1)).toBe(0);
    const peaks = rotations.filter((r) => r !== 0).map(Math.abs);
    expect(peaks[peaks.length - 1]!).toBeLessThan(peaks[0]!);
  });

  it("bursts eight sparkles evenly around the control", () => {
    const spots = sparkleTargets();
    expect(spots).toHaveLength(SPARKLE_COUNT);
    expect(new Set(spots.map((s) => `${s.x.toFixed(3)},${s.y.toFixed(3)}`)).size).toBe(8);
    for (const spot of spots) expect(Math.hypot(spot.x, spot.y)).toBeCloseTo(26, 6);
  });

  it("finds the centre of a rectangle", () => {
    expect(center({ left: 10, top: 20, width: 40, height: 60 })).toEqual({ x: 30, y: 50 });
  });
});

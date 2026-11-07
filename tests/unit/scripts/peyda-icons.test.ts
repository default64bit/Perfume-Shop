// @vitest-environment node
import { describe, expect, it } from "vitest";
import { encodeIco } from "../../../scripts/brand/ico";
import { centre, fitInside, inkAlpha, maskDisc, opaqueBounds } from "../../../scripts/brand/peyda-art";

describe("inkAlpha", () => {
  it("is transparent for paper, opaque for ink and linear between", () => {
    expect(inkAlpha(255)).toBe(0);
    expect(inkAlpha(201)).toBe(0);
    expect(inkAlpha(200)).toBe(0);
    expect(inkAlpha(60)).toBe(255);
    expect(inkAlpha(0)).toBe(255);
    expect(inkAlpha(130)).toBe(127);
  });
});

describe("opaqueBounds", () => {
  it("returns the tight box of non-zero alpha, or null for an empty mask", () => {
    const alpha = new Uint8Array(5 * 4);
    expect(opaqueBounds(alpha, 5, 4)).toBeNull();
    alpha[1 * 5 + 2] = 9;
    alpha[2 * 5 + 3] = 255;
    expect(opaqueBounds(alpha, 5, 4)).toEqual({ left: 2, top: 1, width: 2, height: 2 });
  });
});

describe("maskDisc", () => {
  it("clears pixels outside the disc and keeps the centre", () => {
    const alpha = new Uint8Array(10 * 10).fill(255);
    const out = maskDisc(alpha, 10, 10, 4);
    expect(out[0]).toBe(0);
    expect(out[5 * 10 + 5]).toBe(255);
    expect(alpha[0]).toBe(255);
  });
});

describe("fitInside and centre", () => {
  it("scales the longer side to the limit and centres the result", () => {
    expect(fitInside(200, 100, 82)).toEqual({ width: 82, height: 41 });
    expect(fitInside(1, 1000, 10)).toEqual({ width: 1, height: 10 });
    expect(centre(100, { width: 82, height: 41 })).toEqual({ left: 9, top: 29 });
  });
});

describe("encodeIco", () => {
  it("writes a header, one directory entry per image and the PNG payloads at the recorded offsets", () => {
    const a = Buffer.from("png-a");
    const b = Buffer.from("png-bb");
    const ico = encodeIco([
      { size: 16, png: a },
      { size: 256, png: b },
    ]);
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(2);
    expect(ico.readUInt8(6)).toBe(16);
    expect(ico.readUInt8(6 + 16)).toBe(0); // 256 is stored as 0
    expect(ico.readUInt16LE(6 + 6)).toBe(32);
    expect(ico.readUInt32LE(6 + 8)).toBe(a.length);
    const offsetA = ico.readUInt32LE(6 + 12);
    const offsetB = ico.readUInt32LE(6 + 16 + 12);
    expect(offsetA).toBe(6 + 32);
    expect(offsetB).toBe(offsetA + a.length);
    expect(ico.subarray(offsetA, offsetA + a.length)).toEqual(a);
    expect(ico.subarray(offsetB)).toEqual(b);
  });

  it("rejects an empty list and out-of-range sizes", () => {
    expect(() => encodeIco([])).toThrow();
    expect(() => encodeIco([{ size: 512, png: Buffer.alloc(1) }])).toThrow();
  });
});

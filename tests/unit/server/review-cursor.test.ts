import { describe, expect, it } from "vitest";
import { decodeReviewCursor, encodeReviewCursor } from "../../../server/utils/review-cursor";

const position = { verifiedAt: "2026-01-01T12:00:00.123456Z", createdAt: "2026-01-01T11:00:00.000001Z", id: "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01" };
const token = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("review cursor", () => {
  it("round-trips a position as URL-safe text", () => {
    const encoded = encodeReviewCursor(position);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeReviewCursor(encoded)).toEqual(position);
  });

  it("rejects text that is not a cursor", () => {
    for (const bad of ["", "!!!", "a".repeat(600), "bm90IGpzb24", token(null), token([]), token("x")]) expect(decodeReviewCursor(bad)).toBeNull();
  });

  it("rejects a cursor with a wrong version, field type or format", () => {
    const ok = { v: 1, a: position.verifiedAt, c: position.createdAt, i: position.id };
    expect(decodeReviewCursor(token(ok))).toEqual(position);
    for (const bad of [{ ...ok, v: 2 }, { ...ok, a: 5 }, { ...ok, a: "yesterday" }, { ...ok, c: "2026-01-01" }, { ...ok, i: "not-a-uuid" }, { ...ok, i: undefined }]) {
      expect(decodeReviewCursor(token(bad))).toBeNull();
    }
  });
});

// @vitest-environment node
import { describe, expect, it } from "vitest";
import { decodeWalletCursor, encodeWalletCursor } from "../../../server/utils/wallet-cursor";

const position = { createdAt: "2026-10-23T12:00:00.123456Z", id: "0190a000-0000-7000-8000-000000000001" };

describe("wallet cursor", () => {
  it("round-trips a position, keeping the microseconds", () => {
    const token = encodeWalletCursor(position);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeWalletCursor(token)).toEqual(position);
  });

  it("is opaque: the token does not show the key", () => {
    expect(encodeWalletCursor(position)).not.toContain("2026");
  });

  it.each([
    ["empty", ""],
    ["not base64url", "!!!"],
    ["not JSON", Buffer.from("nope").toString("base64url")],
    ["wrong version", Buffer.from(JSON.stringify({ v: 2, t: position.createdAt, i: position.id })).toString("base64url")],
    ["bad timestamp", Buffer.from(JSON.stringify({ v: 1, t: "yesterday", i: position.id })).toString("base64url")],
    ["bad id", Buffer.from(JSON.stringify({ v: 1, t: position.createdAt, i: "x'; DROP TABLE users;--" })).toString("base64url")],
    ["a number", Buffer.from("12").toString("base64url")],
    ["too long", "a".repeat(2000)],
  ])("rejects a %s token", (_label, token) => {
    expect(decodeWalletCursor(token)).toBeNull();
  });
});

// @vitest-environment node
import { describe, expect, it } from "vitest";
import { INTENT_TTL_MS, isIntentStale, parseStoredIntent } from "~~/shared/utils/sign-in-intent";

const NOW = 1_800_000_000_000;
const intent = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({ kind: "favorite", payload: { perfumeId: "p1" }, returnPath: "/perfume/x", createdAt: NOW, ...overrides });

describe("sign-in intent expiry", () => {
  it("is fresh until 30 minutes have passed", () => {
    expect(INTENT_TTL_MS).toBe(30 * 60 * 1000);
    expect(isIntentStale({ createdAt: NOW }, NOW + INTENT_TTL_MS - 1)).toBe(false);
    expect(isIntentStale({ createdAt: NOW }, NOW + INTENT_TTL_MS)).toBe(true);
  });
});

describe("parseStoredIntent", () => {
  it("restores a fresh valid intent", () => {
    expect(parseStoredIntent(intent(), NOW + 1000)).toEqual({
      kind: "favorite",
      payload: { perfumeId: "p1" },
      returnPath: "/perfume/x",
      createdAt: NOW,
    });
  });

  it("drops stale, unknown-kind and malformed values", () => {
    expect(parseStoredIntent(intent(), NOW + INTENT_TTL_MS)).toBeNull();
    expect(parseStoredIntent(intent({ kind: "delete-everything" }), NOW)).toBeNull();
    expect(parseStoredIntent(intent({ returnPath: 5 }), NOW)).toBeNull();
    expect(parseStoredIntent(intent({ createdAt: "now" }), NOW)).toBeNull();
    expect(parseStoredIntent("not json", NOW)).toBeNull();
    expect(parseStoredIntent("null", NOW)).toBeNull();
    expect(parseStoredIntent(null, NOW)).toBeNull();
    expect(parseStoredIntent("", NOW)).toBeNull();
  });
});

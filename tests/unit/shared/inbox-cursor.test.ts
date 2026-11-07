// @vitest-environment node
import { describe, expect, it } from "vitest";
import { inboxListQuerySchema } from "~~/shared/schemas/admin-notifications";
import { encodeInboxCursor, parseInboxCursor } from "~~/shared/utils/inbox-cursor";

const ID = "0b9f8c1e-3a52-4f6e-9d1a-7c2e5b8a4d10";

describe("inbox cursor", () => {
  it("round-trips the (createdAt, id) pair", () => {
    const wire = encodeInboxCursor({ createdAt: "2026-11-07T10:00:00.123Z", id: ID });
    expect(wire).toBe(`2026-11-07T10:00:00.123Z_${ID}`);
    expect(parseInboxCursor(wire)).toEqual({ createdAt: new Date("2026-11-07T10:00:00.123Z"), id: ID });
  });

  it("encodes a Date", () => {
    expect(encodeInboxCursor({ createdAt: new Date("2026-11-07T10:00:00.000Z"), id: ID })).toBe(`2026-11-07T10:00:00.000Z_${ID}`);
  });

  it("rejects anything that is not a timestamp and a uuid", () => {
    for (const bad of ["", "abc", ID, "2026-11-07T10:00:00.123Z", "2026-11-07T10:00:00.123Z_", `yesterday_${ID}`, `2026-13-45T10:00:00.123Z_${ID}`, `2026-11-07T10:00:00.123Z_${ID}x`, "2026-11-07T10:00:00.123Z_'; drop table notifications"]) {
      expect(parseInboxCursor(bad), bad).toBeNull();
    }
  });
});

describe("inbox list query: after", () => {
  it("is optional and parsed into a cursor", () => {
    expect(inboxListQuerySchema.parse({}).after).toBeUndefined();
    expect(inboxListQuerySchema.parse({ tab: "open", after: `2026-11-07T10:00:00.123Z_${ID}` }).after).toEqual({ createdAt: new Date("2026-11-07T10:00:00.123Z"), id: ID });
  });

  it("is a validation failure when malformed", () => {
    const result = inboxListQuerySchema.safeParse({ after: "nope" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["after"]);
  });
});

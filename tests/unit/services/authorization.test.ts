// @vitest-environment node
import { describe, expect, it } from "vitest";
import { authorizePermission, authorizeUser } from "../../../server/services/authorization";
import type { ResolvedSession } from "../../../server/services/session.service";

const session = (overrides: Partial<ResolvedSession> = {}): ResolvedSession => ({
  sessionId: "s",
  userId: "u1",
  isAdmin: true,
  permissions: ["view-orders"],
  givenName: null,
  familyName: null,
  ...overrides,
});

const denial = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error as { statusCode: number; data: { code: string } };
  }
  return null;
};

describe("authorizeUser", () => {
  it("answers 401 unauthenticated without a valid session", () => {
    expect(denial(() => authorizeUser(null))).toMatchObject({ statusCode: 401, data: { code: "unauthenticated" } });
  });

  it("passes any valid session through", () => {
    const valid = session({ isAdmin: false, permissions: [] });
    expect(authorizeUser(valid)).toBe(valid);
  });
});

describe("authorizePermission", () => {
  it("answers 401 for no session, never 403 or 404", () => {
    expect(denial(() => authorizePermission(null, "view-orders"))).toMatchObject({
      statusCode: 401,
      data: { code: "unauthenticated" },
    });
  });

  it("answers 403 forbidden for a valid non-admin session", () => {
    expect(denial(() => authorizePermission(session({ isAdmin: false, permissions: [] }), "view-orders"))).toMatchObject({
      statusCode: 403,
      data: { code: "forbidden" },
    });
  });

  it("answers 403 forbidden for an admin lacking the key, even if other keys are held", () => {
    expect(denial(() => authorizePermission(session(), "view-users"))).toMatchObject({
      statusCode: 403,
      data: { code: "forbidden" },
    });
  });

  it("denies a non-admin even if a permission list were somehow present", () => {
    expect(denial(() => authorizePermission(session({ isAdmin: false, permissions: ["view-orders"] }), "view-orders"))).toMatchObject({
      statusCode: 403,
    });
  });

  it("returns an actor that knows its permissions", () => {
    const actor = authorizePermission(session({ permissions: ["view-orders", "view-users"] }), "view-orders");
    expect(actor.userId).toBe("u1");
    expect(actor.has("view-users")).toBe(true);
    expect(actor.has("manage-roles")).toBe(false);
  });
});

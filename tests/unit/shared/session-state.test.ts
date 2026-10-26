// @vitest-environment node
import { describe, expect, it } from "vitest";
import { deriveSessionState } from "~~/shared/utils/session-state";
import { isPrivatePagePath } from "~~/shared/utils/route-rules";

describe("deriveSessionState", () => {
  it("is loading until data or an error arrives", () => {
    expect(deriveSessionState({ data: undefined, isError: false })).toBe("loading");
  });

  it("maps payloads to guest, user and admin", () => {
    expect(deriveSessionState({ data: { loggedIn: false }, isError: false })).toBe("guest");
    expect(
      deriveSessionState({
        data: { loggedIn: true, user: { givenName: null, familyName: null, isAdmin: false, permissions: [] } },
        isError: false,
      }),
    ).toBe("user");
    expect(
      deriveSessionState({
        data: { loggedIn: true, user: { givenName: "A", familyName: null, isAdmin: true, permissions: ["view-users"] } },
        isError: false,
      }),
    ).toBe("admin");
  });

  it("reports error only when there is no data, so a failed refresh keeps the visitor signed in", () => {
    expect(deriveSessionState({ data: undefined, isError: true })).toBe("error");
    expect(deriveSessionState({ data: { loggedIn: false }, isError: true })).toBe("guest");
  });
});

describe("isPrivatePagePath", () => {
  it.each(["/cart", "/en/cart", "/profile/orders", "/profile/wallet?topup=7", "/en/profile/addresses", "/en/checkout", "/sign-in", "/admin", "/en/admin/x"])(
    "%s is private",
    (path) => expect(isPrivatePagePath(path)).toBe(true),
  );
  it.each(["/", "/en", "/shop", "/en/perfume/x", "/about", "/cartoon", "/profiles", "/wallet", "/en/orders/5"])("%s is not", (path) =>
    expect(isPrivatePagePath(path)).toBe(false),
  );
});

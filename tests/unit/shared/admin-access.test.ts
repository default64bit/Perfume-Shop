// @vitest-environment node
import { describe, expect, it } from "vitest";
import { adminRouteAccess, isAdminAddress } from "~~/shared/utils/admin-access";

describe("isAdminAddress", () => {
  it.each(["/admin", "/en/admin", "/Admin/", "/ADMIN", "/en/admin/", "/EN/ADMIN/products", "/admin/a/b?x=1", "/en/Admin#top"])(
    "matches %s",
    (path) => expect(isAdminAddress(path)).toBe(true),
  );

  it.each(["/", "/en", "/administrator", "/adminx", "/en/administrator", "/shop/admin", "/en/shop/admin", "/api/v1/admin/x", "/fa/admin", "/e/admin"])(
    "does not match %s",
    (path) => expect(isAdminAddress(path)).toBe(false),
  );
});

describe("adminRouteAccess (client route middleware decision)", () => {
  const admin = { loggedIn: true, user: { isAdmin: true, permissions: ["view-users"] } };

  it("allows an admin on the dashboard (no permission needed)", () => {
    expect(adminRouteAccess(admin, undefined)).toBe("allow");
  });
  it("allows an admin holding the page permission, denies one without it", () => {
    expect(adminRouteAccess(admin, "view-users")).toBe("allow");
    expect(adminRouteAccess(admin, "view-orders")).toBe("deny");
  });
  it.each([
    ["guest", { loggedIn: false }],
    ["normal user", { loggedIn: true, user: { isAdmin: false, permissions: [] } }],
    ["missing payload", undefined],
  ])("denies a %s", (_name, session) => {
    expect(adminRouteAccess(session as never, undefined)).toBe("deny");
  });
});

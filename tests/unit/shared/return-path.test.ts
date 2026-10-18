// @vitest-environment node
import { describe, expect, it } from "vitest";
import { privateRouteRedirect, sanitizeReturnPath } from "~~/shared/utils/return-path";

describe("sanitizeReturnPath", () => {
  it.each(["/profile", "/en/wallet", "/shop?sort=popular&gender=women", "/perfume/x#review", "/"])("keeps the safe path %s", (path) => {
    expect(sanitizeReturnPath(path)).toBe(path);
  });

  it.each([
    "//evil.example",
    "https://evil.example",
    "http://evil.example/a",
    "javascript:alert(1)",
    "/\\evil",
    "/\\\\evil",
    "evil",
    "",
    "/sign-in",
    "/en/sign-in",
    "/sign-in?redirect=/x",
    "/profile\n/x",
    "/a\u0000b",
    "/a\tb",
    "/%2F%2Fevil.example",
  ])("falls back to / for %j", (path) => {
    expect(sanitizeReturnPath(path)).toBe("/");
  });

  it("falls back for non-strings and arrays", () => {
    expect(sanitizeReturnPath(undefined)).toBe("/");
    expect(sanitizeReturnPath(["/a", "/b"])).toBe("/");
    expect(sanitizeReturnPath(null)).toBe("/");
  });

  it("uses a given fallback", () => {
    expect(sanitizeReturnPath("//x", "/en")).toBe("/en");
  });
});

describe("privateRouteRedirect", () => {
  it.each(["/profile", "/profile/orders", "/wallet", "/orders/7", "/checkout", "/checkout/pay"])("sends a guest from %s to /sign-in", (path) => {
    expect(privateRouteRedirect({ path, search: "", redirect: undefined, signedIn: false })).toBe(
      `/sign-in?redirect=${encodeURIComponent(path)}`,
    );
  });

  it("keeps the English prefix and the query string", () => {
    expect(privateRouteRedirect({ path: "/en/profile/orders", search: "?page=2", redirect: undefined, signedIn: false })).toBe(
      `/en/sign-in?redirect=${encodeURIComponent("/en/profile/orders?page=2")}`,
    );
  });

  it("never guards public pages, the cart or the admin (which keeps its own 404)", () => {
    for (const path of ["/", "/shop", "/cart", "/en/cart", "/admin", "/en/admin/products", "/profile-x", "/sign-in/x"]) {
      expect(privateRouteRedirect({ path, search: "", redirect: undefined, signedIn: false })).toBeNull();
    }
  });

  it("leaves a signed-in visitor on private routes alone", () => {
    expect(privateRouteRedirect({ path: "/profile", search: "", redirect: undefined, signedIn: true })).toBeNull();
  });

  it("sends a signed-in visitor on /sign-in to the sanitized redirect, or home", () => {
    expect(privateRouteRedirect({ path: "/sign-in", search: "", redirect: "/wallet", signedIn: true })).toBe("/wallet");
    expect(privateRouteRedirect({ path: "/sign-in", search: "", redirect: "//evil.example", signedIn: true })).toBe("/");
    expect(privateRouteRedirect({ path: "/en/sign-in", search: "", redirect: undefined, signedIn: true })).toBe("/en");
  });

  it("lets a guest see /sign-in", () => {
    expect(privateRouteRedirect({ path: "/sign-in", search: "", redirect: "/wallet", signedIn: false })).toBeNull();
  });
});

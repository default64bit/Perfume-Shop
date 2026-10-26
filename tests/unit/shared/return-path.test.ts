// @vitest-environment node
import { describe, expect, it } from "vitest";
import { privateRouteRedirect, sanitizeReturnPath } from "~~/shared/utils/return-path";

describe("sanitizeReturnPath", () => {
  it.each([
    "/profile",
    "/profile/addresses",
    "/profile/wallet?topup=7",
    "/profile/favorites",
    "/en/profile/orders",
    "/en/profile/addresses/",
    "/shop?sort=popular&gender=women",
    "/perfume/x#review",
    "/",
  ])("keeps the safe path %s", (path) => {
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
  it.each([
    "/profile",
    "/profile/",
    "/profile/addresses",
    "/profile/wallet",
    "/profile/favorites",
    "/profile/orders",
    "/checkout",
    "/checkout/pay",
  ])("sends a guest from %s to /sign-in", (path) => {
    expect(privateRouteRedirect({ path, search: "", redirect: undefined, signedIn: false })).toBe(
      `/sign-in?redirect=${encodeURIComponent(path)}`,
    );
  });

  it.each(["/en/profile", "/en/profile/", "/en/profile/addresses", "/en/profile/wallet", "/en/profile/favorites", "/en/profile/orders"])(
    "sends a guest from %s to the English /en/sign-in",
    (path) => {
      expect(privateRouteRedirect({ path, search: "", redirect: undefined, signedIn: false })).toBe(
        `/en/sign-in?redirect=${encodeURIComponent(path)}`,
      );
    },
  );

  it("keeps the topup return parameter in the redirect target", () => {
    expect(privateRouteRedirect({ path: "/profile/wallet", search: "?topup=7", redirect: undefined, signedIn: false })).toBe(
      `/sign-in?redirect=${encodeURIComponent("/profile/wallet?topup=7")}`,
    );
  });

  it("no longer guards the retired /wallet and /orders paths (they answer the normal 404)", () => {
    for (const path of ["/wallet", "/en/wallet", "/orders/7", "/en/orders"]) {
      expect(privateRouteRedirect({ path, search: "", redirect: undefined, signedIn: false }), path).toBeNull();
    }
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
    expect(privateRouteRedirect({ path: "/sign-in", search: "", redirect: "/profile/wallet", signedIn: true })).toBe("/profile/wallet");
    expect(privateRouteRedirect({ path: "/sign-in", search: "", redirect: "//evil.example", signedIn: true })).toBe("/");
    expect(privateRouteRedirect({ path: "/en/sign-in", search: "", redirect: undefined, signedIn: true })).toBe("/en");
  });

  it("lets a guest see /sign-in", () => {
    expect(privateRouteRedirect({ path: "/sign-in", search: "", redirect: "/profile/wallet", signedIn: false })).toBeNull();
  });
});

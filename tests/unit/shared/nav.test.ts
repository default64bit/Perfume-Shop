// @vitest-environment node
import { describe, expect, it } from "vitest";
import { activeNavItem, activeProfileSection, activeTab, isPrivateUserOrAdminPath } from "~~/shared/utils/nav";

describe("activeNavItem", () => {
  it.each([
    ["/", "home"],
    ["/en", "home"],
    ["/en/", "home"],
    ["/?x=1#faq", "home"],
    ["/en#faq", "home"],
    ["/shop", "shop"],
    ["/shop/", "shop"],
    ["/shop?brand=1", "shop"],
    ["/shop/anything/nested", "shop"],
    ["/en/shop", "shop"],
    ["/en/shop/x", "shop"],
    ["/perfume/oud-royal", "shop"],
    ["/en/perfume/oud-royal", "shop"],
    ["/blog", "blog"],
    ["/blog/", "blog"],
    ["/blog/winter-guide", "blog"],
    ["/blog/category/buying-guides", "blog"],
    ["/en/blog", "blog"],
    ["/en/blog/winter-guide", "blog"],
    ["/about", "about"],
    ["/en/about", "about"],
    ["/en/about/", "about"],
  ] as const)("%s activates %s", (path, item) => {
    expect(activeNavItem(path)).toBe(item);
  });

  it.each(["/cart", "/en/checkout", "/profile", "/sign-in", "/en/sign-in", "/policies/privacy", "/nope", "/shopping", "/aboutus", "/admin"])(
    "%s activates nothing",
    (path) => {
      expect(activeNavItem(path)).toBeNull();
    },
  );
});

describe("activeTab", () => {
  it.each([
    ["/", "home"],
    ["/en/shop/x", "shop"],
    ["/perfume/x", "shop"],
    ["/cart", "cart"],
    ["/en/checkout", "cart"],
    ["/checkout/pay", "cart"],
    ["/profile", "profile"],
    ["/profile/orders", "profile"],
    ["/en/profile/orders", "profile"],
    ["/profile/addresses", "profile"],
    ["/profile/wallet", "profile"],
    ["/profile/favorites/", "profile"],
    ["/en/profile/addresses", "profile"],
    ["/en/profile/favorites/", "profile"],
  ] as const)("%s activates %s", (path, tab) => {
    expect(activeTab(path)).toBe(tab);
  });

  it("never activates a tab on sign-in, blog, or error pages", () => {
    expect(activeTab("/sign-in")).toBeNull();
    expect(activeTab("/blog")).toBeNull();
    expect(activeTab("/en/blog/winter-guide")).toBeNull();
    expect(activeTab("/missing")).toBeNull();
  });
});

describe("isPrivateUserOrAdminPath", () => {
  it("is true for private user routes and admin, in both locales", () => {
    for (const path of [
      "/profile",
      "/profile/",
      "/profile/addresses",
      "/profile/wallet",
      "/profile/favorites",
      "/profile/orders",
      "/en/profile",
      "/en/profile/orders",
      "/en/profile/addresses/",
      "/checkout",
      "/cart",
      "/admin",
      "/en/admin/x",
    ]) {
      expect(isPrivateUserOrAdminPath(path), path).toBe(true);
    }
    for (const path of ["/", "/shop", "/en/about", "/perfume/x"]) expect(isPrivateUserOrAdminPath(path), path).toBe(false);
  });

  it("no longer lists the retired /wallet and /orders bases", () => {
    for (const path of ["/wallet", "/en/wallet/topup", "/orders", "/orders/5", "/en/orders/5"]) {
      expect(isPrivateUserOrAdminPath(path), path).toBe(false);
    }
  });

  it("does not match lookalike prefixes", () => {
    for (const path of ["/profile-x", "/profiles", "/en/profilex/wallet"]) expect(isPrivateUserOrAdminPath(path), path).toBe(false);
  });
});

describe("activeProfileSection", () => {
  it("maps each profile path to its section, in both locales and with a trailing slash", () => {
    const cases: Array<[string, string | null]> = [
      ["/profile", "account"],
      ["/profile/", "account"],
      ["/profile/addresses", "addresses"],
      ["/profile/wallet", "wallet"],
      ["/profile/orders", "orders"],
      ["/profile/orders/0190a000-0000-7000-8000-0000000000cc", "orders"],
      ["/en/profile/orders/0190a000-0000-7000-8000-0000000000cc?state=paid", "orders"],
      ["/profile/favorites", "favorites"],
      ["/en/profile", "account"],
      ["/en/profile/wallet/", "wallet"],
      ["/en/profile/favorites?x=1", "favorites"],
    ];
    for (const [path, section] of cases) expect(activeProfileSection(path), path).toBe(section);
  });

  it("is null outside the profile and for unknown sub-paths", () => {
    for (const path of ["/", "/shop", "/en/cart", "/profile-x", "/profile/unknown", "/en/profile/wallet/extra", "/profile/orders/a/b", "/profile/wallet/0190a000-0000-7000-8000-0000000000cc"]) {
      expect(activeProfileSection(path), path).toBeNull();
    }
  });

  it("keeps Home inactive and the mobile Profile tab active on every profile path", () => {
    for (const path of ["/profile", "/profile/orders", "/en/profile/wallet"]) {
      expect(activeNavItem(path), path).toBeNull();
      expect(activeTab(path), path).toBe("profile");
    }
  });
});

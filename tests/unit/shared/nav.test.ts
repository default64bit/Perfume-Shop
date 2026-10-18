// @vitest-environment node
import { describe, expect, it } from "vitest";
import { activeNavItem, activeTab, isPrivateUserOrAdminPath } from "~~/shared/utils/nav";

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
  ] as const)("%s activates %s", (path, tab) => {
    expect(activeTab(path)).toBe(tab);
  });

  it("never activates a tab on sign-in or error pages", () => {
    expect(activeTab("/sign-in")).toBeNull();
    expect(activeTab("/missing")).toBeNull();
  });
});

describe("isPrivateUserOrAdminPath", () => {
  it("is true for private user routes and admin, in both locales", () => {
    for (const path of ["/profile", "/en/profile/orders", "/wallet", "/orders/5", "/checkout", "/cart", "/admin", "/en/admin/x"]) {
      expect(isPrivateUserOrAdminPath(path), path).toBe(true);
    }
    for (const path of ["/", "/shop", "/en/about", "/perfume/x"]) expect(isPrivateUserOrAdminPath(path), path).toBe(false);
  });
});

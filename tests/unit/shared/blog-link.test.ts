// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isAllowedInternalShopPath } from "../../../shared/utils/blog-link";

const UUID_1 = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const UUID_2 = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";

describe("isAllowedInternalShopPath", () => {
  it.each([
    "/",
    "/shop",
    "/about",
    "/contact",
    "/blog",
    "/blog/winter-perfume-guide",
    "/blog/top-10-oud-scents",
    "/blog/category/buying-guides",
    "/policies/terms",
    "/policies/privacy",
    "/policies/delivery_and_tracking",
    "/policies/cancellation_and_refunds",
    `/shop?gender=women&temperature=cold&sort=cheapest`,
    `/shop?brand=${UUID_1}&note=${UUID_2}&occasion=${UUID_1}&available=1&priceMin=100000&priceMax=500000&size=50&promotion=${UUID_2}&q=oud`,
    `/shop?gender=men&gender=unisex`,
  ])("accepts valid locale-neutral public path %s", (path) => {
    expect(isAllowedInternalShopPath(path)).toBe(true);
  });

  it.each([
    // Empty, whitespace, schemes, protocol-relative
    "",
    " ",
    "/shop ",
    " /shop",
    "https://peyda.ir/shop",
    "http://localhost:3000/shop",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "mailto:hi@example.com",
    "tel:+989120000000",
    "//evil.com/shop",
    "/shop//extra",
    // Locale prefixes are forbidden (links are stored locale-neutrally)
    "/en",
    "/en/",
    "/en/shop",
    "/en/blog/winter-guide",
    "/fa",
    "/fa/about",
    // Traversal, backslashes, encoded slashes/dots/nulls
    "/../admin",
    "/blog/../admin",
    "/blog/%2e%2e/admin",
    "/blog/%2E%2E",
    "/shop/%2e%2e",
    "/blog/foo%2fbar",
    "/blog/foo%5cbar",
    "/blog/foo%00bar",
    "/\\evil.com",
    "/blog\\guide",
    "/%E0%A4%A",
    "/blog/%77inter-guide",
    // Private, admin, API, media, or non-allowlisted routes
    "/admin",
    "/admin/blog",
    "/profile",
    "/checkout",
    "/cart",
    "/sign-in",
    "/api/v1/public/blog/articles",
    "/_media/images/x.webp",
    "/perfume/royal-oud",
    "/policies/unknown",
    "/policies/",
    "/blog/",
    "/blog/category",
    "/blog/category/",
    "/blog/Bad_Slug",
    `/blog/${"a".repeat(121)}`,
    `/blog/category/${"a".repeat(81)}`,
    // Hash fragments
    "/shop#filters",
    "/about#story",
    // Query strings on non-/shop routes
    "/about?utm_source=x",
    "/contact?ref=1",
    "/blog?page=2",
    "/blog/winter-guide?utm_source=x",
    "/policies/terms?v=1",
    // Invalid /shop query strings
    "/shop?",
    "/shop?unknown=1",
    "/shop?brand=not-a-uuid",
    "/shop?gender=kids",
    "/shop?temperature=hot",
    "/shop?available=2",
    "/shop?sort=random",
    "/shop?priceMin=-1",
    "/shop?priceMin=500&priceMax=100",
    "/shop?size=0",
    "/shop?size=1001",
    "/shop?promotion=bad",
    "/shop?q=",
    "/shop?q=%20%20",
    `/shop?q=${"a".repeat(101)}`,
    "/shop?sort=newest&sort=oldest",
    "/shop?available=1&available=1",
  ])("rejects disallowed or unsafe path %s", (path) => {
    expect(isAllowedInternalShopPath(path)).toBe(false);
  });

  it("rejects /shop queries exceeding the multi-value cap", () => {
    const many = Array.from({ length: 51 }, () => `brand=${UUID_1}`).join("&");
    expect(isAllowedInternalShopPath(`/shop?${many}`)).toBe(false);
  });
});

// @vitest-environment node
import { describe, expect, it } from "vitest";
import { surfaceForPath } from "~~/shared/utils/surface";

describe("surfaceForPath", () => {
  it.each([
    ["/", "storefront"],
    ["/en", "storefront"],
    ["/en/", "storefront"],
    ["/shop?sort=popular#results", "storefront"],
    ["/en/perfume/oud-royal", "storefront"],
    ["/administrator", "storefront"],
    ["/shop/admin", "storefront"],
    ["/admin", "admin"],
    ["/admin/", "admin"],
    ["/admin/products?page=2", "admin"],
    ["/en/admin", "admin"],
    ["/en/admin/products", "admin"],
    ["/Admin/", "admin"],
    ["/EN/ADMIN/products", "admin"],
  ] as const)("%s is %s", (path, surface) => {
    expect(surfaceForPath(path)).toBe(surface);
  });
});

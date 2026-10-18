// @vitest-environment node
import { describe, expect, it } from "vitest";
import { localizedPath } from "~~/shared/utils/locale-path";

describe("localizedPath", () => {
  it("leaves Persian paths unprefixed and prefixes English ones, even for routes that do not exist yet", () => {
    expect(localizedPath("/shop", "fa")).toBe("/shop");
    expect(localizedPath("/shop", "en")).toBe("/en/shop");
    expect(localizedPath("/profile/orders", "en")).toBe("/en/profile/orders");
    expect(localizedPath("/", "fa")).toBe("/");
    expect(localizedPath("/", "en")).toBe("/en");
    expect(localizedPath("cart", "en")).toBe("/en/cart");
  });
});

// @vitest-environment node
import { describe, expect, it } from "vitest";
import { languageSwitchHref, localeHomePath } from "~~/shared/utils/locale-switch";

describe("languageSwitchHref", () => {
  it("keeps query and hash on the equivalent page", () => {
    expect(
      languageSwitchHref({
        target: "en",
        switchPath: "/en/shop",
        search: "?sort=popular",
        hash: "#results",
      }),
    ).toBe("/en/shop?sort=popular#results");
  });

  it("does not duplicate a query the router already appended", () => {
    expect(
      languageSwitchHref({
        target: "fa",
        switchPath: "/shop?sort=popular#results",
        search: "?sort=popular",
        hash: "#results",
      }),
    ).toBe("/shop?sort=popular#results");
  });

  it("swaps only the prefix on the admin surface", () => {
    expect(
      languageSwitchHref({
        target: "fa",
        switchPath: "/admin/products",
        search: "?page=2",
        hash: "",
      }),
    ).toBe("/admin/products?page=2");
  });

  it("lands on the other locale's home when no equivalent exists", () => {
    expect(
      languageSwitchHref({ target: "en", switchPath: "", search: "?x=1", hash: "#y" }),
    ).toBe("/en");
    expect(
      languageSwitchHref({ target: "fa", switchPath: undefined, search: "", hash: "" }),
    ).toBe("/");
  });

  it("maps locales to their home paths", () => {
    expect(localeHomePath("fa")).toBe("/");
    expect(localeHomePath("en")).toBe("/en");
  });
});

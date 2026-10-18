// @vitest-environment node
import { describe, expect, it } from "vitest";
import { catalogLinks } from "~~/shared/utils/catalog-routes";
import { formatToman, railKeyAction } from "~~/shared/utils/mega-menu";

describe("railKeyAction (logical, RTL-aware)", () => {
  it("moves with Up/Down and clamps at the ends", () => {
    expect(railKeyAction("ArrowDown", "ltr", 0)).toEqual({ type: "move", index: 1 });
    expect(railKeyAction("ArrowDown", "ltr", 2)).toEqual({ type: "move", index: 2 });
    expect(railKeyAction("ArrowUp", "rtl", 1)).toEqual({ type: "move", index: 0 });
    expect(railKeyAction("ArrowUp", "ltr", 0)).toEqual({ type: "move", index: 0 });
  });

  it("enters the panel with the inline-end arrow only", () => {
    expect(railKeyAction("ArrowRight", "ltr", 0)).toEqual({ type: "enter" });
    expect(railKeyAction("ArrowLeft", "ltr", 0)).toBeNull();
    expect(railKeyAction("ArrowLeft", "rtl", 0)).toEqual({ type: "enter" });
    expect(railKeyAction("ArrowRight", "rtl", 0)).toBeNull();
  });

  it("ignores other keys", () => {
    expect(railKeyAction("Enter", "ltr", 0)).toBeNull();
    expect(railKeyAction("a", "rtl", 1)).toBeNull();
  });
});

describe("formatToman", () => {
  it("uses Western digits in English and Persian digits and separators in Persian", () => {
    expect(formatToman(1250000, "en")).toBe("1,250,000");
    expect(formatToman(1250000, "fa")).toBe("۱٬۲۵۰٬۰۰۰");
    expect(formatToman(950, "fa")).toBe("۹۵۰");
  });
});

describe("catalogLinks", () => {
  it("builds locale-aware shop and perfume links from ids and slugs", () => {
    const fa = catalogLinks("fa");
    const en = catalogLinks("en");
    expect(fa.brand("B 1")).toBe("/shop?brand=B%201");
    expect(en.note("n-2")).toBe("/en/shop?note=n-2");
    expect(en.perfume("royal-oud")).toBe("/en/perfume/royal-oud");
    expect(fa.shop()).toBe("/shop");
  });
});

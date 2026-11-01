// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PROVINCES, PROVINCE_KEYS } from "~~/shared/constants/provinces";
import { filterProvinces, isProvinceKey, provinceKeyFromName, provinceName, provincePrintName, sortedProvinces } from "~~/shared/utils/provinces";

describe("provinces", () => {
  it("lists Iran's 31 provinces once each, with a Persian and an English name", () => {
    expect(PROVINCES).toHaveLength(31);
    expect(new Set(PROVINCE_KEYS).size).toBe(31);
    expect(new Set(PROVINCES.map((p) => p.fa)).size).toBe(31);
    expect(new Set(PROVINCES.map((p) => p.en)).size).toBe(31);
    for (const key of PROVINCE_KEYS) expect(key).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it("names a province in the viewer's language and prints it in Persian on the packing slip", () => {
    expect(provinceName("tehran", "fa")).toBe("تهران");
    expect(provinceName("tehran", "en")).toBe("Tehran");
    expect(provincePrintName("razavi-khorasan")).toBe("خراسان رضوی");
    expect(isProvinceKey("tehran")).toBe(true);
    expect(isProvinceKey("Tehran")).toBe(false);
  });

  it("maps free text in either language, ignoring spaces, half-spaces and Arabic letter variants", () => {
    expect(provinceKeyFromName("تهران")).toBe("tehran");
    expect(provinceKeyFromName("  tehran ")).toBe("tehran");
    expect(provinceKeyFromName("Fars")).toBe("fars");
    expect(provinceKeyFromName("خراسان‌رضوی")).toBe("razavi-khorasan");
    expect(provinceKeyFromName("خراسان  رضوی")).toBe("razavi-khorasan");
    expect(provinceKeyFromName("يزد")).toBe("yazd");
    expect(provinceKeyFromName("كرمان")).toBe("kerman");
    expect(provinceKeyFromName("Narnia")).toBeNull();
    expect(provinceKeyFromName("")).toBeNull();
  });

  it("sorts alphabetically in the viewer's language", () => {
    const en = sortedProvinces("en").map((p) => p.en);
    expect(en).toEqual([...en].sort((a, b) => a.localeCompare(b, "en")));
    expect(sortedProvinces("fa").slice(0, 2).map((p) => p.key)).toEqual(["east-azerbaijan", "west-azerbaijan"]); // آ sorts first
  });

  it("finds all three Khorasans by «خراسان», by either spelling of the letters, and by English text", () => {
    expect(filterProvinces("خراسان", "fa").map((p) => p.key).sort()).toEqual(["north-khorasan", "razavi-khorasan", "south-khorasan"]);
    expect(filterProvinces("خراسان", "en")).toHaveLength(3);
    expect(filterProvinces("كرمان", "fa").map((p) => p.key).sort()).toEqual(["kerman", "kermanshah"]);
    expect(filterProvinces("khor", "en")).toHaveLength(3);
    expect(filterProvinces("zzz", "en")).toEqual([]);
    expect(filterProvinces("", "en")).toHaveLength(31);
  });
});

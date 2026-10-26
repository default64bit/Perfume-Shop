// @vitest-environment node
import { describe, expect, it } from "vitest";
import { catalogLinks } from "~~/shared/utils/catalog-routes";

describe("catalog search link", () => {
  it("builds /shop?q= with the raw text URL-encoded, per locale", () => {
    expect(catalogLinks("fa").search("rose water")).toBe("/shop?q=rose%20water");
    expect(catalogLinks("en").search("rose")).toBe("/en/shop?q=rose");
    expect(catalogLinks("fa").search("گل & رز")).toBe(`/shop?q=${encodeURIComponent("گل & رز")}`);
  });
});

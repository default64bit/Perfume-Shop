import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const FILES = [
  "app/components/design-system/TextField.vue",
  "app/components/design-system/ShopButton.vue",
  "app/components/design-system/EmptyState.vue",
  "app/components/design-system/ResponsiveDialog.vue",
  "app/components/shop/ProfileNav.vue",
  "app/components/shop/ProfileSection.vue",
];

// Storefront primitives style themselves only through shared tokens (ADR-0024): no colour literals
// and none of the admin surface's shadcn colour tokens, so the storefront theme owns their colours.
describe.each(FILES)("%s", (file) => {
  const source = readFileSync(file, "utf8");

  it("has no hard-coded colours", () => {
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch)\(/);
    expect(source).not.toMatch(/\[#|bg-\[|text-\[#|border-\[#/);
  });

  it("uses no admin (shadcn default) colour tokens", () => {
    const admin = /(?<![\w-])(?:bg|text|border|ring|fill|stroke)-(?:background|foreground|popover|primary|secondary|muted|accent|destructive|input|ring|card)(?:-foreground)?(?![\w-])/;
    expect(source).not.toMatch(admin);
  });
});

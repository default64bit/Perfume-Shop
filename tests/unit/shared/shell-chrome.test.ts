// @vitest-environment node
import { describe, expect, it } from "vitest";
import { chromeSets } from "~~/shared/utils/shell-chrome";

describe("chromeSets", () => {
  it("renders both sets until hydration, whatever the viewport (the server cannot know it)", () => {
    expect(chromeSets(false, true)).toEqual({ desktop: true, mobile: true });
    expect(chromeSets(false, false)).toEqual({ desktop: true, mobile: true });
  });

  it("keeps exactly one set after hydration: desktop at lg and above", () => {
    expect(chromeSets(true, true)).toEqual({ desktop: true, mobile: false });
  });

  it("keeps exactly one set after hydration: the mobile bars below lg", () => {
    expect(chromeSets(true, false)).toEqual({ desktop: false, mobile: true });
  });
});

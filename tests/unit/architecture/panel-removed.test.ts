// @vitest-environment node
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("legacy panel scaffold", () => {
  it("is deleted (admin-shell spec)", () => {
    expect(existsSync(join(__dirname, "../../../app/components/panel"))).toBe(false);
  });
});

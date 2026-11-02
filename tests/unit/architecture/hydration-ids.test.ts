// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../../..");

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// Vue's useId() adds a path segment for every component that has a server-prefetch hook. A hook that
// is registered on the server only (behind `import.meta.server`) therefore makes the component and
// all its descendants generate different ids on the server than on the client, which shows up as
// hydration id mismatches (and dangling aria references) on Reka components. Register the hook
// unconditionally and put the condition inside the callback.
const CONDITIONAL_PREFETCH = /import\.meta\.(server|client)[^\n]*onServerPrefetch|onServerPrefetch[^\n]*import\.meta\.(server|client)/;

describe("hydration ids (generated ids must match between server and client)", () => {
  it("never registers onServerPrefetch conditionally on the environment", () => {
    const offenders = ["app/composables", "app/components", "app/pages", "app/layouts"]
      .flatMap((dir) => walk(join(root, dir)))
      .filter((file) => /\.(ts|vue)$/.test(file))
      .filter((file) => CONDITIONAL_PREFETCH.test(readFileSync(file, "utf8")))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });

  it("detects a conditional registration (negative control)", () => {
    // Built by concatenation: the Nuxt test environment rewrites a literal `import.meta.server`.
    const meta = "import.meta" + ".server";
    expect(CONDITIONAL_PREFETCH.test(`if (${meta}) onServerPrefetch(() => x());`)).toBe(true);
    expect(CONDITIONAL_PREFETCH.test(`if (${meta} && enabled) onServerPrefetch(() => x());`)).toBe(true);
    expect(CONDITIONAL_PREFETCH.test("onServerPrefetch(async () => { if (enabled) await x(); });")).toBe(false);
  });
});

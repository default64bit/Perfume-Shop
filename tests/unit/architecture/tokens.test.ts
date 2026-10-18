// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../../..");
const css = readFileSync(join(root, "app/assets/css/tailwind.css"), "utf8");

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** The body of the first rule whose selector line equals `selector`. */
function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`missing block ${selector}`);
  const end = css.indexOf("\n}", start);
  return css.slice(start, end);
}

const light = block('html[data-surface="storefront"]');
const dark = block('html[data-surface="storefront"].dark');

describe("storefront token layer", () => {
  it("defines every --shop-* variable used by a Tailwind alias", () => {
    const defined = new Set([...light.matchAll(/(--shop-[\w-]+):/g)].map((m) => m[1]));
    const aliases = [...css.matchAll(/--(?:color|radius|spacing|shadow|font)-shop-[\w-]+:\s*var\((--shop-[\w-]+)\)/g)];
    expect(aliases.length).toBeGreaterThan(20);
    for (const [, variable] of aliases) expect(defined.has(variable!), variable).toBe(true);
  });

  it("overrides in dark only variables that exist in light", () => {
    const defined = new Set([...light.matchAll(/(--shop-[\w-]+):/g)].map((m) => m[1]));
    for (const [, variable] of dark.matchAll(/(--shop-[\w-]+):/g)) {
      expect(defined.has(variable!), variable).toBe(true);
    }
  });

  it("keeps hex literals inside the storefront blocks only", () => {
    const outside = css.replace(light, "").replace(dark, "");
    expect(outside.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });

  it("does not touch the admin shadcn token blocks from the storefront layer", () => {
    for (const selector of [":root", ".dark"]) {
      expect(block(selector)).not.toContain("--shop-");
    }
  });

  it("bridges shadcn variables only inside the storefront selector", () => {
    expect(light).toContain("--background: var(--shop-bg)");
    expect(light).toContain("--popover: var(--shop-popover)");
    expect(light).not.toContain("--radius:");
    expect(light).not.toContain("--font-sans");
  });

  it("loads fonts from self-hosted packages, never a font CDN", () => {
    expect(css).not.toContain("fonts.googleapis.com");
    expect(css).toContain("@fontsource/inter/latin-400.css");
    expect(css).toContain("@fontsource/vazirmatn/arabic-400.css");
  });

  it("enables the shadcn data-* variants", () => {
    for (const name of ["open", "closed", "checked", "unchecked", "selected", "disabled", "active", "horizontal", "vertical"]) {
      expect(css).toContain(`@custom-variant data-${name} `);
    }
  });
});

describe("Vue components", () => {
  it("contain no hard-coded hex colors", () => {
    const offenders = walk(join(root, "app"))
      .filter((file) => file.endsWith(".vue"))
      .filter((file) => /(?<![&\w])#[0-9a-fA-F]{6}\b|(?<![&\w])#[0-9a-fA-F]{3}\b(?![\w-])/.test(readFileSync(file, "utf8").replace(/<script[\s\S]*?<\/script>/g, (s) => s)))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });
});

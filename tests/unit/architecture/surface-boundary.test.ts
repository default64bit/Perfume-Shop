// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../../..");
const app = join(root, "app");

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const adminFiles = [
  ...walk(join(app, "components/admin")),
  ...walk(join(app, "pages/admin")),
  ...walk(join(app, "composables/admin")),
  join(app, "pages/admin.vue"),
  join(app, "layouts/admin.vue"),
].filter((file) => existsSync(file) && /\.(vue|ts)$/.test(file));

// Names of auto-imported storefront components (PascalCase file names).
const storefrontComponents = [
  ...walk(join(app, "components/design-system")),
  ...walk(join(app, "components/shop")),
]
  .filter((file) => file.endsWith(".vue"))
  .map((file) => file.split("/").pop()!.replace(/\.vue$/, ""));

function violations(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const found: string[] = [];
  if (/components\/(design-system|shop)\b/.test(source)) found.push("imports a storefront component path");
  if (/--shop-|(?<![\w-])[\w:]*-?shop-(bg|surface|ink|muted|line|inverse|soft|popover|secondary|destructive|success|warning|info|ring|scrim|card|panel|pill|page|sm|md|lg|xl)\b/.test(source)) {
    found.push("uses a storefront token or utility");
  }
  for (const name of storefrontComponents) {
    if (new RegExp(`<${name}[\\s/>]`).test(source)) found.push(`renders storefront component <${name}>`);
  }
  return found;
}

describe("admin / storefront boundary (ADR-0012, ADR-0024)", () => {
  it("keeps admin code free of storefront components and tokens", () => {
    const report = adminFiles.flatMap((file) =>
      violations(file).map((reason) => `${relative(root, file)}: ${reason}`),
    );
    expect(report).toEqual([]);
  });

  it("detects a violation (negative control)", () => {
    const sample = `<script setup>import X from "~/components/shop/X.vue"</script><div class="bg-shop-surface" />`;
    expect(/components\/(design-system|shop)\b/.test(sample)).toBe(true);
    expect(/(?<![\w-])[\w:]*-?shop-(surface)\b/.test(sample)).toBe(true);
  });
});

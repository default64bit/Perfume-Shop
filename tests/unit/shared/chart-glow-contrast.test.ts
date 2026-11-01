import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Glow keeps every mark and text at 3:1 or more against the card, in light and dark (admin-analytics spec "Chart styles",
// ADR-0031). The tokens are named CSS variables, so the test reads them from the stylesheet and converts OKLCH to sRGB.
const css = readFileSync("app/assets/css/tailwind.css", "utf8");

/** The declarations of `--name: value;` inside the first block that starts with `selector {` after `from`. */
function block(selector: string, from: number): Record<string, string> {
  const start = css.indexOf(`${selector} {`, from);
  const end = css.indexOf("}", start);
  const out: Record<string, string> = {};
  for (const match of css.slice(start, end).matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[match[1]!] = match[2]!.trim();
  return out;
}
const glowStart = css.indexOf("Glow (admin-analytics spec");
const light = { ...block(":root", 0), ...block(":root", glowStart) };
const dark = { ...block(".dark", 0), ...block(".dark", glowStart) };

function oklchToLuminance(value: string): number {
  const match = /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(value);
  if (!match) throw new Error(`not an oklch colour: ${value}`);
  const [L, C, h] = [Number(match[1]), Number(match[2]), (Number(match[3]) * Math.PI) / 180];
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((c) => Math.min(1, Math.max(0, c)));
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [oklchToLuminance(a), oklchToLuminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("Glow tokens in %s", (_scheme, tokens) => {
  const card = tokens["--card"]!;
  it("defines every token", () => {
    for (const name of ["bar", "bar-fade", "bar-dim", "bar-dim-fade", "bar-negative", "bar-negative-fade", "hatch", "grid", "text", "focus", "line-from", "line-to", "halo"]) expect(tokens[`--chart-glow-${name}`], name).toBeTruthy();
  });

  it.each(["bar", "bar-negative", "line-from", "line-to", "text", "focus"])("keeps %s at 3:1 or more against the card", (name) => {
    expect(contrast(tokens[`--chart-glow-${name}`]!, card)).toBeGreaterThanOrEqual(3);
  });

  it("draws the glow halo in dark only", () => {
    if (_scheme === "light") expect(tokens["--chart-glow-halo"]).toBe("transparent");
    else expect(tokens["--chart-glow-halo"]).not.toBe("transparent");
  });
});

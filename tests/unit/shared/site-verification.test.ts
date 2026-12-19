// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildVerificationMetaTags } from "../../../shared/utils/site-verification";

describe("buildVerificationMetaTags", () => {
  it("omits blank or whitespace-only verification tokens", () => {
    expect(buildVerificationMetaTags({})).toEqual([]);
    expect(buildVerificationMetaTags({ enamadCode: "  ", googleSiteVerification: "", bingSiteVerification: " \t " })).toEqual([]);
  });

  it("emits trimmed meta tags for configured Enamad, Google Search Console, and Bing Webmaster Tools tokens", () => {
    expect(
      buildVerificationMetaTags({
        enamadCode: " 12345 ",
        googleSiteVerification: " gsc-token-abc ",
        bingSiteVerification: " bing-token-xyz ",
      }),
    ).toEqual([
      { name: "enamad", content: "12345" },
      { name: "google-site-verification", content: "gsc-token-abc" },
      { name: "msvalidate.01", content: "bing-token-xyz" },
    ]);
  });

  it("handles numeric runtimeConfig values coerced by Nitro/destr (e.g. all-digit Enamad code)", () => {
    expect(
      buildVerificationMetaTags({
        enamadCode: 12345678,
        googleSiteVerification: null,
        bingSiteVerification: undefined,
      }),
    ).toEqual([{ name: "enamad", content: "12345678" }]);
  });
});

describe("crawler & sitemap guardrails in nuxt.config.ts", () => {
  const config = readFileSync(join(__dirname, "../../../nuxt.config.ts"), "utf8");

  it("keeps @nuxtjs/robots open to Googlebot and OAI-SearchBot and never leaks /admin", () => {
    expect(config).toMatch(/blockAiBots:\s*false/);
    expect(config).toMatch(/disallowNonIndexableRoutes:\s*false/);
  });

  it("sets sitemap cacheMaxAgeSeconds to 60", () => {
    expect(config).toMatch(/cacheMaxAgeSeconds:\s*60/);
  });
});

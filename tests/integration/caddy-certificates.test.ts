import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Certificate policy of the Caddyfile, served by the stock Caddy base image (owner decision 2026-11-07). The static
// assertions always run; the adapt assertions need a Caddy image in CADDY_TEST_IMAGE (any Caddy 2.10, e.g. caddy:2.10.2).
const caddyfile = readFileSync("Caddyfile", "utf8");
const directives = caddyfile.replace(/^\s*#.*\n/gm, "");

describe("Caddyfile certificates", () => {
  it("issues with Caddy's own HTTP-01/TLS-ALPN-01 challenges, with no DNS provider or API key", () => {
    expect(directives).not.toMatch(/^\s*dns /m);
    expect(directives).not.toContain("ARVAN_API_KEY");
    expect(directives).not.toMatch(/disable_(http|tlsalpn)_challenge/);
  });

  it("uses Let's Encrypt only, selected globally by CADDY_ACME_CA, with no ZeroSSL fallback", () => {
    expect(directives).toMatch(/^\{\n\temail \{\$ACME_EMAIL\}\n\n?\tacme_ca \{\$CADDY_ACME_CA\}\n\}/);
    expect(directives).not.toMatch(/zerossl|issuer |cert_issuer|^\s*tls /im);
  });
});

const image = process.env.CADDY_TEST_IMAGE;
describe.skipIf(!image)("Caddyfile certificates, adapted by Caddy", () => {
  function adapt(ca: string) {
    const env = { ACME_EMAIL: "ops@shop.test", SITE_DOMAIN: "shop.test", MEDIA_DOMAIN: "media.test", ERRORS_DOMAIN: "errors.test", NUXT_S3_PUBLIC_BUCKET: "perfume-public", CADDY_ACME_CA: ca };
    const args = Object.entries(env).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
    return spawnSync("docker", ["run", "--rm", ...args, "-v", `${resolve("Caddyfile")}:/etc/caddy/Caddyfile:ro`, image!, "caddy", "adapt", "--config", "/etc/caddy/Caddyfile"], { encoding: "utf8", timeout: 120_000 });
  }

  it("configures exactly one ACME issuer, the selected Let's Encrypt directory", () => {
    for (const ca of ["https://acme-v02.api.letsencrypt.org/directory", "https://acme-staging-v02.api.letsencrypt.org/directory"]) {
      const result = adapt(ca);
      expect(result.status, result.stderr).toBe(0);
      const policies = JSON.parse(result.stdout).apps.tls.automation.policies as Array<{ issuers: Array<{ module: string; ca: string }> }>;
      expect(policies.flatMap((policy) => policy.issuers)).toEqual([expect.objectContaining({ module: "acme", ca })]);
    }
  });

  it("refuses an empty CADDY_ACME_CA instead of falling back to Caddy's default issuers", () => {
    const result = adapt("");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("acme_ca");
  });
});

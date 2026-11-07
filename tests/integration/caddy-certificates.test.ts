import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Certificate policy of the Caddyfile, served by the stock Caddy base image (static assertions; owner decision 2026-11-07).
const caddyfile = readFileSync("Caddyfile", "utf8");

describe("Caddyfile certificates", () => {
  it("issues with Caddy's own HTTP-01/TLS-ALPN-01 challenges, with no DNS provider or API key", () => {
    expect(caddyfile).not.toMatch(/^\s*dns /m);
    expect(caddyfile).not.toContain("ARVAN_API_KEY");
    expect(caddyfile).not.toMatch(/disable_(http|tlsalpn)_challenge/);
  });

  it("tries Let's Encrypt (staging selectable) before ZeroSSL's ACME endpoint", () => {
    const letsEncrypt = caddyfile.indexOf("dir {$CADDY_ACME_CA}");
    const zeroSsl = caddyfile.indexOf("dir https://acme.zerossl.com/v2/DV90");
    expect(letsEncrypt).toBeGreaterThan(-1);
    expect(zeroSsl).toBeGreaterThan(letsEncrypt);
    expect(caddyfile).toContain("email {$ACME_EMAIL}");
  });

  it("applies the certificate policy to every hostname", () => {
    for (const domain of ["SITE_DOMAIN", "MEDIA_DOMAIN", "ERRORS_DOMAIN"]) {
      expect(caddyfile).toMatch(new RegExp(`\\{\\$${domain}\\} \\{\\n\\timport acme_certificates`));
    }
  });
});

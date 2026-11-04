import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The custom Caddy release image (issue #399). The Caddyfile assertions are static; the image assertions need a built
// image, e.g. `docker build -f ops/caddy/Dockerfile --build-arg CADDY_BUILDER_IMAGE=... -t pshop-caddy-local ops/caddy`
// then `CADDY_TEST_IMAGE=pshop-caddy-local`. CI runs the same checks (scripts/ops/check-caddy-image.sh) before pushing.
const caddyfile = readFileSync("Caddyfile", "utf8");

describe("Caddyfile certificates", () => {
  it("issues with DNS-01 through the Arvan module using the runtime key placeholder", () => {
    expect(caddyfile.match(/dns arvancloud \{env\.ARVAN_API_KEY\}/g)).toHaveLength(2);
    // A parse-time {$ARVAN_API_KEY} would put the key into the adapted configuration.
    expect(caddyfile).not.toMatch(/\{\$ARVAN_API_KEY/);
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
      expect(caddyfile).toMatch(new RegExp(`\\{\\$${domain}\\} \\{\\n\\timport arvan_dns01`));
    }
  });
});

const image = process.env.CADDY_TEST_IMAGE;
describe.skipIf(!image)("custom Caddy image", () => {
  it("lists the Arvan module, validates the Caddyfile and never echoes an invalid key", () => {
    const result = spawnSync("scripts/ops/check-caddy-image.sh", [image!], { encoding: "utf8", timeout: 120_000 });
    expect(`${result.stdout}${result.stderr}`).toContain("check-caddy-image: ok");
    expect(result.status).toBe(0);
  });
});

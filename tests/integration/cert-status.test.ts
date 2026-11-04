import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// `scripts/ops/cert-status.sh` (run by `just release-status`) reads each hostname's certificate expiry from the local
// Caddy through a loopback TLS handshake with SNI. Tested with short-lived self-signed certificates served by
// `openssl s_server`. Skipped (not passed) when openssl is unavailable.
const hasOpenssl = spawnSync("openssl", ["version"]).status === 0;
const dir = mkdtempSync(join(tmpdir(), "cert-status-"));
const servers: ChildProcess[] = [];
let nextPort = 30_000 + Math.floor(Math.random() * 20_000);

async function serve(days: number, host = "shop.test") {
  const port = nextPort++;
  const key = join(dir, `${port}.key`);
  const cert = join(dir, `${port}.crt`);
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", String(days), "-subj", `/CN=${host}`, "-addext", `subjectAltName=DNS:${host}`]);
  expect(made.status, String(made.stderr)).toBe(0);
  const server = spawn("openssl", ["s_server", "-accept", String(port), "-cert", cert, "-key", key, "-www", "-quiet"], { stdio: "ignore" });
  servers.push(server);
  for (let attempt = 0; attempt < 50; attempt++) {
    if (spawnSync("sh", ["-c", `echo | openssl s_client -connect 127.0.0.1:${port} 2>/dev/null | grep -q BEGIN`]).status === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return port;
}

function certStatus(port: number, env: Record<string, string> = {}) {
  const result = spawnSync("bash", ["scripts/ops/cert-status.sh"], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, SITE_DOMAIN: "shop.test", MEDIA_DOMAIN: "shop.test", ERRORS_DOMAIN: "shop.test", CERT_STATUS_ADDR: `127.0.0.1:${port}`, ...env },
    timeout: 60_000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

afterAll(() => {
  for (const server of servers) server.kill();
});

describe.skipIf(!hasOpenssl)("cert-status", () => {
  it("warns for a certificate that expires in under 14 days", async () => {
    const { status, output } = certStatus(await serve(2));
    expect(status).toBe(0);
    expect(output).toMatch(/WARNING: .*shop\.test.* expires in [12] day/);
  });

  it("reports a long-lived certificate without a warning", async () => {
    const { status, output } = certStatus(await serve(60));
    expect(status).toBe(0);
    expect(output).toMatch(/shop\.test.*expires .* \(\d+ days\)/);
    expect(output).not.toContain("WARNING");
  });

  it("checks every configured hostname with its own line", async () => {
    const { output } = certStatus(await serve(60), { MEDIA_DOMAIN: "media.test", ERRORS_DOMAIN: "errors.test" });
    for (const host of ["shop.test", "media.test", "errors.test"]) expect(output).toContain(host);
  });

  it("also checks the derived www hostname", async () => {
    const { output } = certStatus(await serve(60));
    expect(output).toMatch(/^www\.shop\.test: certificate expires/m);
  });

  it("warns while the Let's Encrypt staging override is set", async () => {
    const { output } = certStatus(await serve(60), { CADDY_ACME_CA: "https://acme-staging-v02.api.letsencrypt.org/directory" });
    expect(output).toMatch(/WARNING: CADDY_ACME_CA is set/);
  });

  it("does not warn about the override when it is unset", async () => {
    const { output } = certStatus(await serve(60));
    expect(output).not.toContain("CADDY_ACME_CA");
  });

  it("warns, without failing, when no certificate is served", () => {
    const { status, output } = certStatus(9);
    expect(status).toBe(0);
    expect(output).toMatch(/WARNING: .*shop\.test.* no certificate/);
  });
});

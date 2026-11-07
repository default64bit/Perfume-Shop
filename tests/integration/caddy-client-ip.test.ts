import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Client IP and the www redirect at the edge (issue #400). The Caddyfile assertions are static. The runtime tests run
// the repository Caddyfile (certificate snippet replaced by plain HTTP, upstreams by an echo server) in the image named
// by CADDY_TEST_IMAGE; any Caddy 2.10 image works, the stock one included. Peers come from two Docker networks: one
// whose subnet lies inside an Arvan range (the host's bridge address is a trusted proxy there) and one that does not.
const caddyfile = readFileSync("Caddyfile", "utf8");
const arvanRanges = readFileSync("ops/caddy/arvan-ips.txt", "utf8");

describe("Caddyfile client IP and www", () => {
  it("trusts only the committed Arvan ranges and reads the client from X-Forwarded-For, strictly", () => {
    expect(caddyfile).toMatch(/servers \{\n\t\timport \/etc\/caddy\/arvan-ips\.txt\n\t\tclient_ip_headers X-Forwarded-For\n\t\ttrusted_proxies_strict\n\t\}/);
    const ranges = arvanRanges.match(/\d+\.\d+\.\d+\.\d+\/\d+/g) ?? [];
    expect(ranges.length).toBeGreaterThanOrEqual(10);
    expect(arvanRanges).toMatch(/^trusted_proxies static \\\n/);
    expect(arvanRanges.trimEnd().split("\n").slice(0, -1).every((line) => line.endsWith(" \\"))).toBe(true);
    expect(arvanRanges.trimEnd().split("\n").at(-1)).not.toMatch(/\\$/);
  });

  it("mounts the range list into the production Caddy container", () => {
    expect(readFileSync("compose.prod.yaml", "utf8")).toContain("./ops/caddy/arvan-ips.txt:/etc/caddy/arvan-ips.txt:ro");
  });

  it("replaces X-Forwarded-For with the verified client address on every reverse_proxy", () => {
    const proxies = caddyfile.match(/reverse_proxy [^\n]*\{\n\s*header_up X-Forwarded-For \{client_ip\}\n\s*\}/g) ?? [];
    expect(proxies).toHaveLength(3);
    expect(caddyfile.match(/^\s*reverse_proxy /gm)).toHaveLength(3);
  });

  it("serves www with the shared certificate policy and a permanent redirect keeping path and query", () => {
    expect(caddyfile).toMatch(/www\.\{\$SITE_DOMAIN\} \{\n\timport acme_certificates\n\tredir https:\/\/\{\$SITE_DOMAIN\}\{uri\} 308\n\}/);
  });
});

const image = process.env.CADDY_TEST_IMAGE;
const hasDocker = spawnSync("docker", ["version"]).status === 0;
const suffix = `${process.pid}`;
const names = { trusted: `pshop400-trusted-${suffix}`, open: `pshop400-open-${suffix}`, backend: `pshop400-backend-${suffix}`, echo: `pshop400-echo-${suffix}`, edge: `pshop400-edge-${suffix}`, peer: `pshop400-peer-${suffix}` };
// 185.143.232.0/22 is an Arvan range; 172.29.231.0/24 is private and in no Arvan range.
const trustedGateway = "185.143.232.1";
const openGateway = "172.29.231.1";
const ips = { trusted: "185.143.232.10", open: "172.29.231.10", trustedClient: "185.143.232.20" };

function docker(...args: string[]) {
  const result = spawnSync("docker", args, { encoding: "utf8", timeout: 120_000 });
  expect(result.status, `docker ${args.join(" ")}\n${result.stderr}`).toBe(0);
  return result.stdout.trim();
}

function get(ip: string, host: string, path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: string; location?: string }>((resolvePromise, reject) => {
    // localAddress is left unset: the kernel picks the bridge address of the network the container IP is on.
    const req = request({ host: ip, port: 80, path, headers: { host, ...headers } }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolvePromise({ status: res.statusCode ?? 0, body, location: res.headers.location }));
    });
    req.on("error", reject);
    req.setTimeout(10_000, () => req.destroy(new Error("timeout")));
    req.end();
  });
}

// A request from a container inside the trusted Arvan-range network: the host's own traffic to a public-looking
// address is not reliably routed, container-to-container traffic is. The peer address seen by Caddy is trustedClient.
function getAsTrustedPeer(host: string, path: string, headers: Record<string, string> = {}) {
  const header = Object.entries({ host, ...headers }).flatMap(([name, value]) => ["--header", `${name}: ${value}`]);
  const result = spawnSync("docker", ["exec", names.peer, "wget", "-qO-", "-T", "10", ...header, `http://${ips.trusted}${path}`], { encoding: "utf8", timeout: 30_000 });
  expect(result.status, result.stderr).toBe(0);
  return { body: result.stdout.trim() };
}

function cleanup() {
  for (const name of [names.edge, names.echo, names.peer]) spawnSync("docker", ["rm", "-f", name]);
  for (const name of [names.trusted, names.open, names.backend]) spawnSync("docker", ["network", "rm", name]);
}

describe.skipIf(!image || !hasDocker)("edge client IP and www redirect (Caddy in front of an echo upstream)", () => {
  beforeAll(async () => {
    cleanup();
    const dir = mkdtempSync(join(tmpdir(), "caddy-client-ip-"));
    // The repository Caddyfile with plain HTTP and no ACME: the certificate snippet is emptied, every site is an
    // http:// address, auto HTTPS is off. Everything else (servers block, reverse_proxy headers, redir) is untouched.
    const edge = caddyfile
      .replace(/\(acme_certificates\) \{[\s\S]*?\n\}\n/, "(acme_certificates) {\n}\n")
      .replace("\temail {$ACME_EMAIL}\n", "\tauto_https off\n")
      .replace(/^((?:www\.)?\{\$(?:SITE|MEDIA|ERRORS)_DOMAIN\} \{)$/gm, "http://$1");
    expect(edge).toContain("http://www.{$SITE_DOMAIN} {");
    writeFileSync(join(dir, "Caddyfile"), edge);
    writeFileSync(join(dir, "echo.Caddyfile"), `{\n\tauto_https off\n}\n:3000, :9000, :8000 {\n\trespond "{http.request.header.X-Forwarded-For}"\n}\n`);

    docker("network", "create", "--internal", names.backend);
    docker("network", "create", "--subnet", "185.143.232.0/24", "--gateway", trustedGateway, names.trusted);
    docker("network", "create", "--subnet", "172.29.231.0/24", "--gateway", openGateway, names.open);
    docker("create", "--name", names.echo, "--network", names.backend, "--network-alias", "app", "--network-alias", "rustfs", "--network-alias", "glitchtip",
      "-v", `${join(dir, "echo.Caddyfile")}:/etc/caddy/Caddyfile:ro`, image!, "caddy", "run", "--config", "/etc/caddy/Caddyfile");
    docker("start", names.echo);
    docker("create", "--name", names.edge, "--network", names.backend,
      "-e", "SITE_DOMAIN=shop.test", "-e", "MEDIA_DOMAIN=media.test", "-e", "ERRORS_DOMAIN=errors.test", "-e", "NUXT_S3_PUBLIC_BUCKET=perfume-public",
      "-v", `${join(dir, "Caddyfile")}:/etc/caddy/Caddyfile:ro`, "-v", `${resolve("ops/caddy/arvan-ips.txt")}:/etc/caddy/arvan-ips.txt:ro`,
      image!, "caddy", "run", "--config", "/etc/caddy/Caddyfile");
    docker("network", "connect", "--ip", ips.trusted, names.trusted, names.edge);
    docker("network", "connect", "--ip", ips.open, names.open, names.edge);
    docker("start", names.edge);
    docker("run", "-d", "--name", names.peer, "--network", names.trusted, "--ip", ips.trustedClient, image!, "sleep", "600");
    for (let attempt = 0; attempt < 50; attempt++) {
      const ready = await get(ips.open, "shop.test", "/").then((r) => r.status === 200, () => false);
      if (ready) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`edge Caddy did not become ready:\n${docker("logs", names.edge)}`);
  }, 120_000);

  afterAll(cleanup);

  it("gives the app the real peer address when a direct request forges X-Forwarded-For", async () => {
    const res = await get(ips.open, "shop.test", "/", { "x-forwarded-for": "6.6.6.6" });
    expect(res).toMatchObject({ status: 200, body: openGateway });
  });

  it("gives the app the real client when a trusted-range peer sends 'forged, real-client'", async () => {
    const res = getAsTrustedPeer("shop.test", "/", { "x-forwarded-for": "6.6.6.6, 203.0.113.9" });
    expect(res.body).toBe("203.0.113.9");
  });

  it("skips trusted proxy hops in a chain and still picks the real client", async () => {
    const res = getAsTrustedPeer("shop.test", "/", { "x-forwarded-for": "6.6.6.6, 203.0.113.9, 185.143.233.7" });
    expect(res.body).toBe("203.0.113.9");
  });

  it("gives the app the trusted peer itself when it forwards no client address", async () => {
    expect(getAsTrustedPeer("shop.test", "/").body).toBe(ips.trustedClient);
  });

  it("treats an untrusted peer that claims to be a proxy as the client itself", async () => {
    const res = await get(ips.open, "shop.test", "/", { "x-forwarded-for": "185.143.232.5, 203.0.113.9" });
    expect(res.body).toBe(openGateway);
  });

  it("applies the same rule to the media and errors hostnames", async () => {
    const media = await get(ips.open, "media.test", "/perfume-public/a.webp", { "x-forwarded-for": "6.6.6.6" });
    const errors = getAsTrustedPeer("errors.test", "/", { "x-forwarded-for": "6.6.6.6, 203.0.113.9" });
    expect(media.body).toBe(openGateway);
    expect(errors.body).toBe("203.0.113.9");
  });

  it("redirects www to the apex with 308, keeping path and query", async () => {
    const res = await get(ips.open, "www.shop.test", "/en/perfumes/rose?sort=new&page=2");
    expect(res.status).toBe(308);
    expect(res.location).toBe("https://shop.test/en/perfumes/rose?sort=new&page=2");
  });
});

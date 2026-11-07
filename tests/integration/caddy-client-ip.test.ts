import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Client IP and the www redirect at the edge (issue #400; no trusted proxies since the owner decision of 2026-11-07).
// The Caddyfile assertions are static. The runtime tests run the repository Caddyfile (ACME replaced by plain HTTP,
// upstreams by an echo server) in the image named by CADDY_TEST_IMAGE; any Caddy 2.10 image works, the stock one
// included. Peers come from two Docker networks: one whose subnet lies inside an ArvanCloud CDN range (trusted before
// 2026-11-07, now an ordinary client) and one private network.
const caddyfile = readFileSync("Caddyfile", "utf8");

describe("Caddyfile client IP and www", () => {
  it("trusts no proxy: no trusted ranges and no client IP header", () => {
    expect(caddyfile.replace(/^\s*#.*\n/gm, "")).not.toMatch(/trusted_proxies|client_ip_headers|servers \{|arvan-ips/);
    expect(readFileSync("compose.prod.yaml", "utf8")).not.toContain("arvan-ips");
  });

  it("replaces X-Forwarded-For with the verified client address on every reverse_proxy", () => {
    const proxies = caddyfile.match(/reverse_proxy [^\n]*\{\n\s*header_up X-Forwarded-For \{client_ip\}\n\s*\}/g) ?? [];
    expect(proxies).toHaveLength(3);
    expect(caddyfile.match(/^\s*reverse_proxy /gm)).toHaveLength(3);
  });

  it("serves www with its own certificate and a permanent redirect keeping path and query", () => {
    expect(caddyfile).toMatch(/www\.\{\$SITE_DOMAIN\} \{\n\tredir https:\/\/\{\$SITE_DOMAIN\}\{uri\} 308\n\}/);
  });
});

const image = process.env.CADDY_TEST_IMAGE;
const hasDocker = spawnSync("docker", ["version"]).status === 0;
const suffix = `${process.pid}`;
const names = { arvan: `pshop400-arvan-${suffix}`, open: `pshop400-open-${suffix}`, backend: `pshop400-backend-${suffix}`, echo: `pshop400-echo-${suffix}`, edge: `pshop400-edge-${suffix}`, peer: `pshop400-peer-${suffix}` };
// 185.143.232.0/22 is an ArvanCloud CDN range; 172.29.231.0/24 is private and in no Arvan range.
const arvanGateway = "185.143.232.1";
const openGateway = "172.29.231.1";
const ips = { arvan: "185.143.232.10", open: "172.29.231.10", arvanPeer: "185.143.232.20" };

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

// A request from a container inside the Arvan-range network: the host's own traffic to a public-looking address is not
// reliably routed, container-to-container traffic is. The peer address seen by Caddy is arvanPeer.
function getAsArvanPeer(host: string, path: string, headers: Record<string, string> = {}) {
  const header = Object.entries({ host, ...headers }).flatMap(([name, value]) => ["--header", `${name}: ${value}`]);
  const result = spawnSync("docker", ["exec", names.peer, "wget", "-qO-", "-T", "10", ...header, `http://${ips.arvan}${path}`], { encoding: "utf8", timeout: 30_000 });
  expect(result.status, result.stderr).toBe(0);
  return { body: result.stdout.trim() };
}

function cleanup() {
  for (const name of [names.edge, names.echo, names.peer]) spawnSync("docker", ["rm", "-f", name]);
  for (const name of [names.arvan, names.open, names.backend]) spawnSync("docker", ["network", "rm", name]);
}

describe.skipIf(!image || !hasDocker)("edge client IP and www redirect (Caddy in front of an echo upstream)", () => {
  beforeAll(async () => {
    cleanup();
    const dir = mkdtempSync(join(tmpdir(), "caddy-client-ip-"));
    // The repository Caddyfile with plain HTTP and no ACME: every site is an http:// address and auto HTTPS is off.
    // Everything else (reverse_proxy headers, redir) is untouched.
    const edge = caddyfile
      .replace("\tacme_ca {$CADDY_ACME_CA}\n", "")
      .replace("\temail {$ACME_EMAIL}\n", "\tauto_https off\n")
      .replace(/^((?:www\.)?\{\$(?:SITE|MEDIA|ERRORS)_DOMAIN\} \{)$/gm, "http://$1");
    expect(edge).toContain("http://www.{$SITE_DOMAIN} {");
    writeFileSync(join(dir, "Caddyfile"), edge);
    writeFileSync(join(dir, "echo.Caddyfile"), `{\n\tauto_https off\n}\n:3000, :9000, :8000 {\n\trespond "{http.request.header.X-Forwarded-For}"\n}\n`);

    docker("network", "create", "--internal", names.backend);
    docker("network", "create", "--subnet", "185.143.232.0/24", "--gateway", arvanGateway, names.arvan);
    docker("network", "create", "--subnet", "172.29.231.0/24", "--gateway", openGateway, names.open);
    docker("create", "--name", names.echo, "--network", names.backend, "--network-alias", "app", "--network-alias", "rustfs", "--network-alias", "glitchtip",
      "-v", `${join(dir, "echo.Caddyfile")}:/etc/caddy/Caddyfile:ro`, image!, "caddy", "run", "--config", "/etc/caddy/Caddyfile");
    docker("start", names.echo);
    docker("create", "--name", names.edge, "--network", names.backend,
      "-e", "SITE_DOMAIN=shop.test", "-e", "MEDIA_DOMAIN=media.test", "-e", "ERRORS_DOMAIN=errors.test", "-e", "NUXT_S3_PUBLIC_BUCKET=perfume-public",
      "-v", `${join(dir, "Caddyfile")}:/etc/caddy/Caddyfile:ro`,
      image!, "caddy", "run", "--config", "/etc/caddy/Caddyfile");
    docker("network", "connect", "--ip", ips.arvan, names.arvan, names.edge);
    docker("network", "connect", "--ip", ips.open, names.open, names.edge);
    docker("start", names.edge);
    docker("run", "-d", "--name", names.peer, "--network", names.arvan, "--ip", ips.arvanPeer, image!, "sleep", "600");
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

  it("gives the app the peer itself when an Arvan-range peer forwards a client address", async () => {
    expect(getAsArvanPeer("shop.test", "/", { "x-forwarded-for": "6.6.6.6, 203.0.113.9" }).body).toBe(ips.arvanPeer);
    expect(getAsArvanPeer("shop.test", "/").body).toBe(ips.arvanPeer);
  });

  it("treats a peer that claims to be a proxy as the client itself", async () => {
    const res = await get(ips.open, "shop.test", "/", { "x-forwarded-for": "185.143.232.5, 203.0.113.9" });
    expect(res.body).toBe(openGateway);
  });

  it("applies the same rule to the media and errors hostnames", async () => {
    const media = await get(ips.open, "media.test", "/perfume-public/a.webp", { "x-forwarded-for": "6.6.6.6" });
    const errors = getAsArvanPeer("errors.test", "/", { "x-forwarded-for": "6.6.6.6, 203.0.113.9" });
    expect(media.body).toBe(openGateway);
    expect(errors.body).toBe(ips.arvanPeer);
  });

  it("redirects www to the apex with 308, keeping path and query", async () => {
    const res = await get(ips.open, "www.shop.test", "/en/perfumes/rose?sort=new&page=2");
    expect(res.status).toBe(308);
    expect(res.location).toBe("https://shop.test/en/perfumes/rose?sort=new&page=2");
  });
});

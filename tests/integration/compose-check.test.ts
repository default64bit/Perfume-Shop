import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const hasDocker = spawnSync("docker", ["compose", "version"]).status === 0;
const fixture = readFileSync("tests/fixtures/compose-check.env", "utf8");

function runCheck(envText: string, cwd: string) {
  const envFile = join(mkdtempSync(join(tmpdir(), "compose-check-env-")), "env");
  writeFileSync(envFile, envText);
  const result = spawnSync("node", [join(process.cwd(), "scripts/ops/compose-check.mjs")], {
    encoding: "utf8",
    cwd,
    env: { PATH: process.env.PATH, COMPOSE_CHECK_ENV_FILE: envFile },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const run = (envText: string) => runCheck(envText, process.cwd());

function withOverlay(file: string, mutate: (text: string) => string) {
  const dir = mkdtempSync(join(tmpdir(), "compose-overlay-"));
  for (const name of ["compose.yaml", "compose.dev.yaml", "compose.prod.yaml", "Caddyfile"]) {
    const text = readFileSync(name, "utf8");
    writeFileSync(join(dir, name), name === file ? mutate(text) : text);
  }
  return runCheck(fixture, dir);
}

describe.skipIf(!hasDocker)("compose-check", () => {
  it("passes for dev and prod with a valid environment", () => {
    const { status, output } = run(fixture);
    expect(output).toContain("compose-check passed");
    expect(status).toBe(0);
  });

  it("fails naming the variable when a required variable is missing", () => {
    const { status, output } = run(fixture.replace(/^NUXT_SESSION_PASSWORD=.*$/m, ""));
    expect(status).not.toBe(0);
    expect(output).toContain("NUXT_SESSION_PASSWORD");
  });

  it("fails on a floating latest tag", () => {
    const { status, output } = withOverlay("compose.yaml", (t) => t.replace(/image: postgres:[^\n]+/, "image: postgres:latest"));
    expect(status).not.toBe(0);
    expect(output).toMatch(/postgres.*latest/);
  });

  it("fails on a base image without a digest pin", () => {
    const { status, output } = withOverlay("compose.yaml", (t) => t.replace(/(image: postgres:[^@\n]+)@sha256:[0-9a-f]{64}/, "$1"));
    expect(status).not.toBe(0);
    expect(output).toMatch(/postgres.*digest/);
  });

  it("fails on a prod-overlay image outside the project GHCR namespace", () => {
    const { status, output } = withOverlay("compose.prod.yaml", (t) => t.replace(/image: \$\{APP_IMAGE_REPO:-ghcr\.io\/default64bit\/perfume-shop\}\/base\/postgres:/, "image: postgres:"));
    expect(status).not.toBe(0);
    expect(output).toMatch(/postgres.*ghcr\.io\/default64bit\/perfume-shop\//);
  });

  it("fails when the prod overlay drifts from the digest pinned in the shared base file", () => {
    const { status, output } = withOverlay("compose.prod.yaml", (t) => t.replace(/(base\/rustfs:[^@\n]+@sha256:)[0-9a-f]{64}/, "$1" + "0".repeat(64)));
    expect(status).not.toBe(0);
    expect(output).toMatch(/rustfs.*does not match/);
  });

  it("fails on a publicly bound database port", () => {
    const { status, output } = withOverlay("compose.yaml", (t) => t.replace("127.0.0.1:${POSTGRES_HOST_PORT:-5432}:5432", "${POSTGRES_HOST_PORT:-5432}:5432"));
    expect(status).not.toBe(0);
    expect(output).toMatch(/postgres.*127\.0\.0\.1/);
  });

  it("fails on a build section in the production overlay", () => {
    const { status, output } = withOverlay("compose.prod.yaml", (t) => t.replace("services:\n", "services:\n  app:\n    build:\n      context: .\n").replace(/\n {2}app:\n {4}image/, "\n  appx:\n    image"));
    expect(status).not.toBe(0);
    expect(output).toMatch(/build section/);
  });

  it("fails when RustFS root credentials leak into another service", () => {
    const { status, output } = withOverlay("compose.yaml", (t) => t.replace("  app:\n    restart: unless-stopped\n    environment:\n", "  app:\n    restart: unless-stopped\n    environment:\n      LEAK: ${RUSTFS_SECRET_KEY}\n"));
    expect(status).not.toBe(0);
    expect(output).toMatch(/RustFS root credential/);
  });

  it("fails when a service loses log rotation", () => {
    const { status, output } = withOverlay("compose.yaml", (t) => t.replace(/ {4}logging:\n {6}driver: json-file\n {6}options:\n {8}max-size: 10m\n {8}max-file: '5'\n/, ""));
    expect(status).not.toBe(0);
    expect(output).toMatch(/log rotation/);
  });

  it("fails when the production caddy service is not the mirrored base image pinned in ops/caddy/base-images.txt", () => {
    const { status, output } = withOverlay("compose.prod.yaml", (t) => t.replace(/(\n {2}caddy:\n(?: {4}#[^\n]*\n)* {4}image: )[^\n]+/, "$1${APP_IMAGE_REPO:-ghcr.io/default64bit/perfume-shop}/caddy:${APP_IMAGE_TAG}"));
    expect(status).not.toBe(0);
    expect(output).toMatch(/caddy: image .* must be the mirrored base image .*base\/caddy:2\.10\.2@sha256:/);
  });
});

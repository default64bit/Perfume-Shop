import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Dry-run of `just deploy` against a disposable Compose project: stub images stand in for CI-built releases,
// there are no real domains and no Caddy/ACME. Skipped (not passed) when Docker or `just` is unavailable.
const available = ["docker compose version", "just --version"].every((command) => {
  const [bin, ...args] = command.split(" ");
  return spawnSync(bin!, args).status === 0;
});

const project = `pshop-dryrun-${process.pid}`;
const apiPort = String(20_000 + Math.floor(Math.random() * 20_000));
const sha = (char: string) => char.repeat(40);
const GOOD_A = sha("a");
const GOOD_B = sha("b");
const MISSING = sha("c");
const stateDir = mkdtempSync(join(tmpdir(), "deploy-state-"));
const logDir = mkdtempSync(join(tmpdir(), "deploy-log-"));
const fixture = Object.fromEntries(
  readFileSync("tests/fixtures/compose-check.env", "utf8")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
);

const baseEnv: Record<string, string> = {
  ...(process.env as Record<string, string>),
  ...fixture,
  APP_ENV: "production",
  DEPLOY_APPROVED: "YES",
  SITE_DOMAIN: "shop.test",
  MEDIA_DOMAIN: "media.test",
  ERRORS_DOMAIN: "errors.test",
  ACME_EMAIL: "ops@shop.test",
  NUXT_PUBLIC_SITE_URL: "https://shop.test",
  NUXT_PUBLIC_MEDIA_BASE_URL: "https://media.test/perfume-public",
  DEPLOY_COMPOSE_FILE: "compose.yaml:compose.prod.yaml:tests/fixtures/deploy-stub/compose.test.yaml",
  DEPLOY_SERVICES: "app notification-worker",
  DEPLOY_PROFILE_ARGS: "",
  DEPLOY_SKIP_MONITORING: "1",
  DEPLOY_STATE_DIR: stateDir,
  DRYRUN_LOG_DIR: logDir,
  COMPOSE_PROJECT_NAME: project,
  APP_HOST_PORT: apiPort,
  VERIFY_SITE_URL: `http://127.0.0.1:${apiPort}/`,
  APP_HEALTH_URL: `http://127.0.0.1:${apiPort}/api/health/live`,
  APP_READY_URL: `http://127.0.0.1:${apiPort}/api/health/ready`,
};

function deploy(target: string, overrides: Record<string, string> = {}) {
  const result = spawnSync("just", ["deploy", target], { encoding: "utf8", env: { ...baseEnv, ...overrides }, timeout: 280_000 });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function compose(...args: string[]) {
  return spawnSync("docker", ["compose", ...args], { encoding: "utf8", env: { ...baseEnv, COMPOSE_FILE: baseEnv.DEPLOY_COMPOSE_FILE!, APP_IMAGE_TAG: GOOD_A } });
}

const containers = () => compose("ps", "-a", "--format", "{{.Name}}").stdout.trim();
const events = () => (existsSync(join(logDir, "events.log")) ? readFileSync(join(logDir, "events.log"), "utf8").trim().split("\n") : []);
const state = () => readFileSync(join(stateDir, "release.env"), "utf8");

function buildStub(tag: string, args: Record<string, string>) {
  const buildArgs = Object.entries(args).flatMap(([key, value]) => ["--build-arg", `${key}=${value}`]);
  const result = spawnSync("docker", ["build", "-q", "-t", `perfume-shop-stub:${tag}`, ...buildArgs, "tests/fixtures/deploy-stub"], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`stub image build failed: ${result.stderr}`);
}

describe.skipIf(!available)("just deploy dry-run", () => {
  beforeAll(() => {
    mkdirSync(logDir, { recursive: true });
    buildStub("infra", {});
    buildStub(GOOD_A, { SHA: GOOD_A });
    buildStub(GOOD_B, { SHA: GOOD_B });
  }, 280_000);

  afterAll(() => {
    compose("--profile", "ops", "down", "--volumes", "--remove-orphans");
    for (const tag of ["infra", GOOD_A, GOOD_B]) spawnSync("docker", ["rmi", "-f", `perfume-shop-stub:${tag}`]);
  }, 120_000);

  it("refuses on guard failures without starting or recording anything", () => {
    const cases: Array<[string, Record<string, string>, string]> = [
      ["short sha", {}, "abc"],
      ["not production", { APP_ENV: "local" }, GOOD_A],
      ["no approval", { DEPLOY_APPROVED: "" }, GOOD_A],
      ["placeholder domain", { SITE_DOMAIN: "shop.example.com", NUXT_PUBLIC_SITE_URL: "https://shop.example.com" }, GOOD_A],
      ["mismatched public URL", { NUXT_PUBLIC_SITE_URL: "https://elsewhere.test" }, GOOD_A],
    ];
    for (const [label, overrides, target] of cases) {
      const { status } = deploy(target, overrides);
      expect(status, label).not.toBe(0);
    }
    expect(containers()).toBe("");
    expect(events()).toEqual([]);
    expect(existsSync(join(stateDir, "release.env"))).toBe(false);
  });

  it("aborts before changing anything when the release image is unavailable", () => {
    const { status, output } = deploy(MISSING);
    expect(status).not.toBe(0);
    expect(output).toContain("DEPLOY FAILED at step: verify images");
    expect(containers()).not.toMatch(/app/);
    expect(events()).toEqual([]);
  });

  it("runs migrate, seed and storage-init before switching the app, then records the release", () => {
    const { status, output } = deploy(GOOD_A);
    expect(output).toContain(`Deployed ${GOOD_A}`);
    expect(status).toBe(0);
    expect(events()).toEqual([`db:migrate ${GOOD_A}`, `db:seed ${GOOD_A}`, `storage:ensure-buckets ${GOOD_A}`, `worker:start ${GOOD_A}`]);
    expect(compose("ps", "--status", "running", "--format", "{{.Service}}").stdout).toMatch(/app/);
    expect(state()).toBe(`CURRENT_SHA=${GOOD_A}\nPREVIOUS_SHA=\n`);
  }, 290_000);

  it("moves the previous release marker on the next deploy and warns only about missing backups", () => {
    const { status, output } = deploy(GOOD_B);
    expect(status).toBe(0);
    expect(output.toLowerCase()).toContain("backup");
    expect(state()).toBe(`CURRENT_SHA=${GOOD_B}\nPREVIOUS_SHA=${GOOD_A}\n`);
  }, 290_000);
});

// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SMS_TEMPLATE_CONFIG_KEYS, smsTemplateEnvName } from "../../../shared/constants/notification-catalog";
import { runtimeConfigSchema } from "../../../server/utils/runtime-config-schema";

// The committed production env template must list every variable production needs (#405). Three sources define "needs":
// the deploy guard (`rl_guards`), production runtime-config validation, and the Compose files that make up the prod stack.

const root = resolve(__dirname, "../../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const OPTIONAL_COMMENTED = new Set(["CADDY_ACME_CA", "VERIFY_SITE_URL", "APP_IMAGE_REPO"]);
// Set per invocation by `just deploy` / the poller, never stored in `.env`.
const PER_RUN = new Set(["APP_IMAGE_TAG", "DEPLOY_APPROVED"]);

const template = read("deploy/production.env.example");
const active = new Map<string, string>();
const commented = new Set<string>();
for (const line of template.split("\n")) {
  const set = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
  if (set) active.set(set[1]!, set[2]!);
  const off = /^#\s*([A-Z][A-Z0-9_]*)=/.exec(line);
  if (off) commented.add(off[1]!);
}

function names(text: string): string[] {
  return [...new Set([...text.matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]!))];
}

function guardVariables(): string[] {
  const lib = read("scripts/ops/release-lib.sh");
  const body = /rl_guards\(\) \{([\s\S]*?)\n\}/.exec(lib)?.[1] ?? "";
  const direct = [...body.matchAll(/"\$\{?([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]!);
  return [...new Set([...names(body), ...direct])].filter((n) => !PER_RUN.has(n));
}

function composeVariables(): string[] {
  return names(read("compose.yaml") + read("compose.prod.yaml")).filter((n) => !PER_RUN.has(n));
}

function validationVariables(): string[] {
  const composeApp = read("compose.yaml");
  const resolveEnv = (nuxtName: string): string | null => {
    const mapping = new RegExp(`^\\s+${nuxtName}: (.*)$`, "m").exec(composeApp)?.[1];
    if (mapping === undefined) return nuxtName;
    return /^\$\{([A-Z][A-Z0-9_]*)/.exec(mapping)?.[1] ?? null; // a literal in Compose is not an .env value
  };
  const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase();
  const walk = (shape: Record<string, { shape?: Record<string, unknown> }>, prefix: string[]): string[] =>
    Object.entries(shape).flatMap(([key, child]) => (child?.shape ? walk(child.shape as Record<string, { shape?: Record<string, unknown> }>, [...prefix, key]) : [`NUXT_${[...prefix, key].map(snake).join("_")}`]));
  const nuxtNames = [
    ...walk(runtimeConfigSchema.shape, []),
    "NUXT_SMS_PROVIDER",
    "NUXT_KAVENEGAR_API_KEY",
    "NUXT_PAYMENT_PROVIDER",
    "NUXT_ZARINPAL_MERCHANT_ID",
    ...SMS_TEMPLATE_CONFIG_KEYS.map((key) => smsTemplateEnvName(key, "fa")),
  ];
  return [...new Set(nuxtNames.map(resolveEnv).filter((n): n is string => n !== null))];
}

function missing(required: string[]): string[] {
  return required.filter((name) => !active.has(name) && !(OPTIONAL_COMMENTED.has(name) && commented.has(name)));
}

describe("deploy/production.env.example coverage", () => {
  it("lists every variable checked by rl_guards", () => {
    const vars = guardVariables();
    expect(vars).toEqual(expect.arrayContaining(["SITE_DOMAIN", "ACME_EMAIL"]));
    expect(missing(vars)).toEqual([]);
  });

  it("lists every variable required by production config validation, including Kavenegar", () => {
    const vars = validationVariables();
    expect(vars).toEqual(expect.arrayContaining(["NUXT_KAVENEGAR_API_KEY", "NUXT_SMS_TEMPLATE_OTP_FA", "NUXT_SMS_TEMPLATE_REFUND_COMPLETED_FA", "DATABASE_URL_DOCKER"]));
    expect(missing(vars)).toEqual([]);
  });

  it("lists every variable interpolated by the production Compose stack", () => {
    const vars = composeVariables();
    expect(vars).toEqual(expect.arrayContaining(["CADDY_ACME_CA", "POSTGRES_PASSWORD"]));
    expect(missing(vars)).toEqual([]);
  });

  it("includes DEPLOY_STATE_DIR and keeps per-run variables out of the file", () => {
    expect(active.get("DEPLOY_STATE_DIR")).toBe("/srv/perfume-shop/shared/.deploy");
    expect(active.has("DEPLOY_APPROVED")).toBe(false);
    expect(active.has("APP_IMAGE_TAG")).toBe(false);
  });

  it("shows CADDY_ACME_CA commented with its Let's Encrypt staging use explained", () => {
    expect(active.has("CADDY_ACME_CA")).toBe(false);
    expect(template).toMatch(/^# CADDY_ACME_CA=https:\/\/acme-staging-v02\.api\.letsencrypt\.org\/directory$/m);
    expect(template).toMatch(/staging/i);
  });
});

describe("deploy/production.env.example placeholders", () => {
  const PLACEHOLDER = /change-me|replace-with|example\.com|<[^>]+>/i;
  // Fixed, non-secret production settings that are real values by design.
  const FIXED: Record<string, RegExp> = {
    APP_ENV: /^production$/,
    DEPLOY_STATE_DIR: /^\/srv\/perfume-shop\/shared\/\.deploy$/,
    NUXT_SMS_PROVIDER: /^kavenegar$/,
    NUXT_PAYMENT_PROVIDER: /^zarinpal$/,
    NUXT_ZARINPAL_SANDBOX: /^false$/,
    NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED: /^(true|false)$/,
    NUXT_ADMIN_CHANNEL_PUSH_ENABLED: /^(true|false)$/,
    NUXT_ZARINPAL_TIMEOUT_MS: /^\d+$/,
    NUXT_KAVENEGAR_TIMEOUT_MS: /^\d+$/,
    NUXT_REFUND_DESTINATION_ENCRYPTION_KEY_VERSION: /^\d+$/,
    POSTGRES_DB: /^[a-z_]+$/,
    POSTGRES_USER: /^[a-z_]+$/,
    APP_DB_USER: /^[a-z_]+$/,
    GLITCHTIP_DB_NAME: /^[a-z_]+$/,
    GLITCHTIP_DB_USER: /^[a-z_]+$/,
    GLITCHTIP_EVENT_RETENTION_DAYS: /^\d+$/,
    NUXT_S3_REGION: /^[a-z0-9-]+$/,
    NUXT_S3_PRIVATE_BUCKET: /^[a-z0-9-]+$/,
    NUXT_S3_PUBLIC_BUCKET: /^[a-z0-9-]+$/,
    BACKUP_S3_REGION: /^[a-z0-9-]+$/,
    POSTGRES_HOST_PORT: /^\d+$/,
    RUSTFS_S3_HOST_PORT: /^\d+$/,
    RUSTFS_CONSOLE_HOST_PORT: /^\d+$/,
    GLITCHTIP_HOST_PORT: /^\d+$/,
    APP_HOST_PORT: /^\d+$/,
    GLITCHTIP_ALLOWED_HOSTS: /example\.com/,
  };

  it("has only placeholders or blanks for every value, apart from fixed non-secret settings", () => {
    const offenders = [...active].filter(([name, value]) => {
      if (value === "") return false;
      if (PLACEHOLDER.test(value)) return false;
      return !FIXED[name]?.test(value);
    });
    expect(offenders.map(([name]) => name)).toEqual([]);
  });

  it("never gives a secret-like variable a non-placeholder value", () => {
    const secretLike = /PASSWORD|SECRET|KEY|TOKEN|DSN|PROXY|MERCHANT|DATABASE_.*URL/;
    const offenders = [...active].filter(([name, value]) => secretLike.test(name) && !/VERSION|PREVIOUS_KEYS/.test(name) && value !== "" && !PLACEHOLDER.test(value));
    expect(offenders.map(([name]) => name)).toEqual([]);
  });

  it("does not hold anything that looks like a real credential", () => {
    expect(template).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(template).not.toMatch(/[A-Za-z0-9+/]{40,}={0,2}/);
  });
});

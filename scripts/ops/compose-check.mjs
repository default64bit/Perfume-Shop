// Validates the fully resolved dev and prod Compose configurations. Non-mutating; starts nothing.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

// APP_IMAGE_TAG is only known at release time; a placeholder lets the production overlay resolve here.
const envFile = process.env.COMPOSE_CHECK_ENV_FILE || ".env";
const publicServices = new Set(["caddy"]);
const loopbackOnly = ["postgres", "rustfs", "glitchtip", "app"];
const rustfsRootServices = new Set(["rustfs", "storage-init"]);
const GHCR_PREFIX = "ghcr.io/default64bit/perfume-shop/";
const DIGEST = /@sha256:[0-9a-f]{64}$/;
// The stock Caddy image production runs: the one digest-pinned line of ops/caddy/base-images.txt (read next to this
// script, so overlay checks from a temporary directory use the repository's pin).
const CADDY_BASE = readFileSync(new URL("../../ops/caddy/base-images.txt", import.meta.url), "utf8")
  .split("\n")
  .find((line) => /^caddy:[^@\s]+@sha256:[0-9a-f]{64}$/.test(line));
if (!CADDY_BASE) throw new Error("ops/caddy/base-images.txt has no digest-pinned caddy:<tag>@sha256:... line");
const stacks = {
  dev: ["compose.yaml", "compose.dev.yaml"],
  prod: ["compose.yaml", "compose.prod.yaml"],
};

function resolve(stack, files) {
  const args = ["compose", "--env-file", envFile, ...files.flatMap((f) => ["-f", f]), "--profile", "*", "config", "--format", "json"];
  const result = spawnSync("docker", args, { encoding: "utf8", env: { ...process.env, COMPOSE_FILE: "", APP_IMAGE_TAG: process.env.APP_IMAGE_TAG || "compose-check" } });
  if (result.status !== 0) return { errors: [`[${stack}] cannot resolve configuration: ${result.stderr.trim() || result.error?.message}`] };
  return { config: JSON.parse(result.stdout), errors: [] };
}

function inspect(stack, config) {
  const errors = [];
  const services = config.services ?? {};
  const rustfsEnv = services.rustfs?.environment ?? {};
  const rootValues = [rustfsEnv.RUSTFS_ACCESS_KEY, rustfsEnv.RUSTFS_SECRET_KEY].filter(Boolean);
  for (const [name, service] of Object.entries(services)) {
    const tag = (service.image ?? "").split("@")[0].split("/").pop().split(":")[1];
    if (!service.image && !service.build) errors.push(`[${stack}] ${name}: has neither image nor build`);
    if (service.image && (!tag || tag === "latest")) errors.push(`[${stack}] ${name}: image "${service.image}" must use a pinned tag, not latest/untagged`);
    if (service.image && stack === "dev" && !service.image.startsWith("perfume-shop-dev:") && !DIGEST.test(service.image)) {
      errors.push(`[${stack}] ${name}: base image "${service.image}" must be pinned by digest (name:tag@sha256:...)`);
    }
    if (service.image && stack === "prod") {
      if (!service.image.startsWith(GHCR_PREFIX)) errors.push(`[${stack}] ${name}: image "${service.image}" must be pulled from ${GHCR_PREFIX}`);
      else if (service.image.startsWith(`${GHCR_PREFIX}base/`) && !DIGEST.test(service.image)) {
        errors.push(`[${stack}] ${name}: base image "${service.image}" must be pinned by digest (name:tag@sha256:...)`);
      }
    }
    if (stack === "prod" && name === "caddy" && service.image !== `${GHCR_PREFIX}base/${CADDY_BASE}`) {
      errors.push(`[${stack}] caddy: image "${service.image}" must be the mirrored base image ${GHCR_PREFIX}base/${CADDY_BASE} (ops/caddy/base-images.txt)`);
    }
    if (stack === "prod" && service.build) errors.push(`[${stack}] ${name}: has a build section; production images come from the registry`);
    const logging = service.logging;
    if (logging?.driver !== "json-file" || !logging.options?.["max-size"] || !logging.options?.["max-file"]) {
      errors.push(`[${stack}] ${name}: missing json-file log rotation (max-size and max-file)`);
    }
    if (!publicServices.has(name)) {
      for (const port of service.ports ?? []) {
        if (port.host_ip !== "127.0.0.1") errors.push(`[${stack}] ${name}: port ${port.published}->${port.target} is not bound to 127.0.0.1`);
      }
    }
    if (!rustfsRootServices.has(name)) {
      for (const [key, value] of Object.entries(service.environment ?? {})) {
        if (key.startsWith("RUSTFS_") || (value && rootValues.includes(value))) errors.push(`[${stack}] ${name}: receives RustFS root credential via ${key}`);
      }
    }
  }
  for (const name of loopbackOnly) if (!services[name]) errors.push(`[${stack}] expected service "${name}" is missing`);
  if (stack === "prod" && !services.caddy) errors.push(`[${stack}] caddy service is missing`);
  if (stack === "dev" && services.caddy) errors.push(`[${stack}] caddy must not be part of the dev stack`);
  return errors;
}

// The prod overlay mirrors each digest-pinned base image of the shared file under ghcr.io/default64bit/perfume-shop/base/
// with the same tag and digest (CI copies them unchanged), so a version bump is one tag-plus-digest edit.
function compareBaseImages(dev, prod) {
  const errors = [];
  for (const [name, service] of Object.entries(dev.services ?? {})) {
    const match = /^(?:.*\/)?([^/:@]+):([^@]+)(@sha256:[0-9a-f]{64})$/.exec(service.image ?? "");
    if (!match || !prod.services?.[name]) continue;
    const expected = `${GHCR_PREFIX}base/${match[1]}:${match[2]}${match[3]}`;
    const actual = prod.services[name].image ?? "";
    if (!actual.endsWith(`/base/${match[1]}:${match[2]}${match[3]}`) && actual.startsWith(GHCR_PREFIX)) {
      errors.push(`[prod] ${name}: image "${actual}" does not match the base file pin; expected "${expected}"`);
    }
  }
  return errors;
}

const errors = [];
const resolved = {};
for (const [stack, files] of Object.entries(stacks)) {
  const { config, errors: resolveErrors } = resolve(stack, files);
  resolved[stack] = config;
  errors.push(...resolveErrors, ...(config ? inspect(stack, config) : []));
}
if (resolved.dev && resolved.prod) errors.push(...compareBaseImages(resolved.dev, resolved.prod));
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\ncompose-check FAILED (${errors.length} problem${errors.length === 1 ? "" : "s"}).`);
  process.exit(1);
}
console.log("compose-check passed: dev and prod configurations resolve and satisfy the exposure, tag, logging and credential rules.");

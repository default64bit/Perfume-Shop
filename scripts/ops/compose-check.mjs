// Validates the fully resolved dev and prod Compose configurations. Non-mutating; starts nothing.
import { spawnSync } from "node:child_process";

// APP_IMAGE_TAG is only known at release time; a placeholder lets the production overlay resolve here.
const envFile = process.env.COMPOSE_CHECK_ENV_FILE || ".env";
const publicServices = new Set(["caddy"]);
const loopbackOnly = ["postgres", "rustfs", "glitchtip", "app"];
const rustfsRootServices = new Set(["rustfs", "storage-init"]);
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

const errors = [];
for (const [stack, files] of Object.entries(stacks)) {
  const { config, errors: resolveErrors } = resolve(stack, files);
  errors.push(...resolveErrors, ...(config ? inspect(stack, config) : []));
}
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\ncompose-check FAILED (${errors.length} problem${errors.length === 1 ? "" : "s"}).`);
  process.exit(1);
}
console.log("compose-check passed: dev and prod configurations resolve and satisfy the exposure, tag, logging and credential rules.");

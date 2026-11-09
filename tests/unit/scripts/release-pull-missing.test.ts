// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// `rl_pull_missing` (scripts/ops/release-lib.sh) against a stub `docker`: only release images the host lacks are
// pulled, in one `compose pull` call, and nothing is pulled when every image is present.
const lib = resolve(__dirname, "../../../scripts/ops/release-lib.sh");

function run(present: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "pull-missing-"));
  const log = join(dir, "calls.log");
  // `compose ... config --images <service>` answers "img-<service>"; `image inspect` succeeds for present images.
  writeFileSync(
    join(dir, "docker"),
    `#!/usr/bin/env bash
echo "$*" >> "${log}"
if [ "$1" = compose ] && [[ " $* " == *" config --images "* ]]; then echo "img-\${@: -1}"; exit 0; fi
if [ "$1" = image ] && [ "$2" = inspect ]; then case " ${present.join(" ")} " in *" $3 "*) exit 0 ;; *) exit 1 ;; esac; fi
exit 0
`,
  );
  chmodSync(join(dir, "docker"), 0o755);
  const result = spawnSync("bash", ["-c", `set -euo pipefail; source "${lib}"; rl_pull_missing`], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
  });
  const calls = readFileSync(log, "utf8").trim().split("\n");
  return { status: result.status, stdout: result.stdout, pulls: calls.filter((call) => call.startsWith("compose") && / pull /.test(` ${call} `)) };
}

describe("rl_pull_missing", () => {
  it("pulls only the services whose image is not on the host, in one call", () => {
    const { status, stdout, pulls } = run(["img-caddy", "img-migrate", "img-seed", "img-storage-init"]);
    expect(status).toBe(0);
    expect(pulls).toEqual(["compose --profile ops --profile edge pull app notification-worker"]);
    expect(stdout).toContain("Already present, not pulled: img-caddy");
  });

  it("pulls nothing when every release image is already present", () => {
    const { status, pulls } = run(["img-app", "img-notification-worker", "img-migrate", "img-seed", "img-storage-init", "img-caddy"]);
    expect(status).toBe(0);
    expect(pulls).toEqual([]);
  });
});

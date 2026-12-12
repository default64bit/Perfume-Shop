import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Contract test for .github/workflows/release-images.yml (deployment spec "Registry and images", issue #8).
// The workflow only runs on master/tags, so these static assertions guard its release invariants on every PR.
const workflow = readFileSync(".github/workflows/release-images.yml", "utf8");

describe("release-images workflow", () => {
  it("runs only for master pushes and vX.Y.Z tags, after the CI gates", () => {
    expect(workflow).toMatch(/branches: \[master\]/);
    expect(workflow).toContain('tags: ["v[0-9]+.[0-9]+.[0-9]+"]');
    expect(workflow).toMatch(/uses: \.\/\.github\/workflows\/ci\.yml/);
    expect(workflow).toMatch(/publish:[\s\S]*?needs: ci/);
  });

  it("allows a manual run that can pick a self-hosted runner and skip CI, only for master", () => {
    expect(workflow).toMatch(/workflow_dispatch:\n\s+inputs:\n\s+runner:[\s\S]*?options: \[ubuntu-24\.04, self-hosted\][\s\S]*?skip_ci:[\s\S]*?type: boolean\n\s+default: false/);
    expect(workflow).toContain("if: ${{ !(inputs.skip_ci && github.ref == 'refs/heads/master') }}");
    // publish still waits for ci and only accepts success or an intentional skip, never a failure or cancellation.
    expect(workflow).toContain("if: ${{ !cancelled() && (needs.ci.result == 'success' || needs.ci.result == 'skipped') }}");
    expect(workflow.match(/runs-on: \$\{\{ inputs\.runner \|\| 'ubuntu-24\.04' \}\}/g)).toHaveLength(2);
  });

  it("does not upload the layer cache from a self-hosted runner", () => {
    expect(workflow.match(/cache-to: \$\{\{ inputs\.runner != 'self-hosted' && 'type=gha,scope=\w+,mode=max' \|\| '' \}\}/g)).toHaveLength(4);
    expect(workflow).not.toMatch(/cache-to: type=gha/);
  });

  it("pushes runtime and tools images tagged only by the full commit SHA", () => {
    expect(workflow).toMatch(/target: runtime[\s\S]*?tags: \$\{\{ steps\.names\.outputs\.app \}\}:\$\{\{ github\.sha \}\}/);
    expect(workflow).toMatch(/target: tools[\s\S]*?tags: \$\{\{ steps\.names\.outputs\.tools \}\}:\$\{\{ github\.sha \}\}/);
  });

  it("builds no Caddy image: production runs the mirrored stock base image", () => {
    expect(workflow).not.toMatch(/outputs\.caddy|ops\/caddy\/Dockerfile|check-caddy-image|caddy-candidate/);
    expect(readFileSync("compose.prod.yaml", "utf8")).toMatch(/\/base\/caddy:[0-9.]+@sha256:[0-9a-f]{64}\n/);
  });

  it("treats the release as existing only when app and tools images both exist, and aliases both", () => {
    expect(workflow).toMatch(/imagetools inspect "\$\{\{ steps\.names\.outputs\.tools \}\}:\$\{GITHUB_SHA\}" > \/dev\/null 2>&1; then/);
    expect(workflow).toMatch(/for image in "\$\{\{ steps\.names\.outputs\.app \}\}" "\$\{\{ steps\.names\.outputs\.tools \}\}"; do/);
  });

  it("never publishes a floating tag", () => {
    expect(workflow).not.toMatch(/:latest|type=raw|type=ref|type=edge|latest=true/);
  });

  it("aliases a version tag to the same digest instead of rebuilding", () => {
    expect(workflow).toMatch(/imagetools create --tag "\$\{image\}:\$\{GITHUB_REF_NAME\}" "\$\{image\}:\$\{GITHUB_SHA\}"/);
  });

  it("scopes package write to the publish job and passes no secret to image builds", () => {
    expect(workflow).toMatch(/^permissions:\n {2}contents: read\n/m);
    expect(workflow.match(/packages: write/g)).toHaveLength(1);
    expect(workflow.match(/deployments: write/g)).toHaveLength(1);
    expect(workflow).not.toMatch(/secrets: inherit/);
    expect(workflow).not.toMatch(/secrets:\s*\|/);
    // The commit SHA is public. It is the only build arg, so each release's bundles land under /_nuxt/<sha>/.
    expect(workflow.match(/build-args: GITHUB_SHA=\$\{\{ github\.sha \}\}/g)).toHaveLength(4);
    expect(workflow).not.toMatch(/build-args: (?!GITHUB_SHA=\$\{\{ github\.sha \}\})/);
    expect(workflow.match(/secrets\.[A-Z_]+/g)).toEqual(["secrets.GITHUB_TOKEN"]);
  });

  it("copies the pinned base images to GHCR before building the release images", () => {
    expect(workflow).toContain('scripts/ops/copy-base-images.sh "${{ steps.names.outputs.base }}"');
    expect(workflow).toContain('echo "base=${repo}/base"');
    expect(workflow.indexOf("copy-base-images.sh")).toBeLessThan(workflow.indexOf("Build and push runtime image"));
  });
});

describe("release-images workflow: GHCR first-push 403 retries", () => {
  // A new package's first push can be denied (write_package) until GHCR links it to the repository; a retry succeeds.
  it("retries the shell pushes through ghcr-retry.sh", () => {
    expect(workflow).toMatch(/scripts\/ops\/ghcr-retry\.sh docker buildx imagetools create --tag "\$\{image\}:\$\{GITHUB_REF_NAME\}"/);
    expect(readFileSync("scripts/ops/copy-base-images.sh", "utf8")).toMatch(/scripts\/ops\/ghcr-retry\.sh docker buildx imagetools create --tag "\$dest" "\$ref"/);
  });

  it.each([
    ["runtime", "app"],
    ["tools", "tools"],
  ])("retries the %s build-and-push step once, only after it failed, with the same SHA tag", (target, output) => {
    const id = `push-${target}`;
    const first = new RegExp(`id: ${id}\\n\\s+if: steps\\.existing\\.outputs\\.exists != 'true'\\n\\s+continue-on-error: true\\n\\s+uses: docker/build-push-action@v6\\n\\s+with:\\n\\s+context: \\.\\n\\s+target: ${target}\\n`);
    expect(workflow).toMatch(first);
    const retry = new RegExp(`if: steps\\.${id}\\.outcome == 'failure'\\n[\\s\\S]*?target: ${target}\\n\\s+push: true\\n\\s+tags: \\$\\{\\{ steps\\.names\\.outputs\\.${output} \\}\\}:\\$\\{\\{ github\\.sha \\}\\}`);
    expect(workflow).toMatch(retry);
    expect(workflow.match(new RegExp(`steps\\.${id}\\.outcome == 'failure'`, "g"))).toHaveLength(1);
  });
});

describe("release-images workflow: deployment job (issue #402)", () => {
  const job = /\n {2}deploy:\n([\s\S]*)$/.exec(workflow)?.[1] ?? "";

  it("is the last job, after CI (or its manual skip) and the publish job, and only for master pushes or manual master runs", () => {
    expect(job).not.toBe("");
    expect(job).toMatch(/needs: \[ci, publish\]/);
    expect(job).toContain("needs.publish.result == 'success'");
    expect(job).toContain("(needs.ci.result == 'success' || needs.ci.result == 'skipped')");
    expect(job).toContain("(github.event_name == 'push' || github.event_name == 'workflow_dispatch') && github.ref == 'refs/heads/master'");
    expect(workflow.lastIndexOf("\n  deploy:")).toBeGreaterThan(workflow.indexOf("\n  publish:"));
  });

  it("creates a production Deployment for the full SHA with no required contexts, no auto-merge and a queued first status", () => {
    expect(job).toMatch(/actions\/github-script@v7/);
    expect(job).toContain("createDeployment");
    expect(job).toContain("ref: context.sha");
    expect(job).toContain('environment: "production"');
    expect(job).toContain("required_contexts: []");
    expect(job).toContain("auto_merge: false");
    expect(job).toContain("createDeploymentStatus");
    expect(job).toContain('state: "queued"');
    expect(job.indexOf("createDeployment(")).toBeLessThan(job.indexOf("createDeploymentStatus"));
  });

  it("holds only deployments: write, using the default token", () => {
    expect(job).toMatch(/permissions:\n {6}deployments: write\n/);
    expect(job).not.toMatch(/packages:|contents: write|id-token/);
    expect(job).not.toMatch(/secrets\./);
  });

  it("no longer claims the workflow never deploys", () => {
    expect(workflow).not.toMatch(/never deploys/);
  });
});

describe("copy-base-images.sh", () => {
  const prefix = "ghcr.io/default64bit/perfume-shop/base";
  const list = spawnSync("scripts/ops/copy-base-images.sh", ["--list", prefix], { encoding: "utf8" });
  const pairs = list.stdout.trim().split("\n").map((line) => line.split(" ") as [string, string]);

  function mirror(initial: "present" | "missing" | "mismatch", copiedDigest: "pinned" | "wrong" = "pinned") {
    const dir = mkdtempSync(join(tmpdir(), "copy-base-images-"));
    try {
      writeFileSync(join(dir, "pairs"), list.stdout);
      writeFileSync(join(dir, "docker"), `#!/usr/bin/env bash
      if [ "$1 $2 $3" = "buildx imagetools create" ]; then
        echo "copy $5 $6"
        if [ "$INITIAL_STATE" = present ]; then
          echo "ERROR: unexpected status from HEAD request to https://registry-1.docker.io/v2/library/caddy/manifests/sha256:abc: 403 Forbidden" >&2
          exit 1
        fi
        touch "$TEST_DIR/copied"
        exit 0
      fi
      [ "$1 $2 $3" = "buildx imagetools inspect" ] || exit 2
      while read -r source destination; do
        [ "$4" = "$destination" ] || continue
        if [ -e "$TEST_DIR/copied" ]; then
          rm "$TEST_DIR/copied"
          [ "$COPIED_DIGEST" = pinned ] || { echo wrong; exit 0; }
        else
          case "$INITIAL_STATE" in
            missing) exit 1 ;;
            mismatch) echo wrong; exit 0 ;;
          esac
        fi
        echo "\${source##*@}"
        exit 0
      done < "$TEST_DIR/pairs"
      exit 2
      `, { mode: 0o755 });
      return spawnSync("scripts/ops/copy-base-images.sh", [prefix], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          TEST_DIR: dir,
          INITIAL_STATE: initial,
          COPIED_DIGEST: copiedDigest,
          GHCR_RETRY_DELAY_SECONDS: "0",
        },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("reuses matching mirrors even when Docker Hub refuses manifest reads", () => {
    const result = mirror("present");
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).not.toMatch(/^copy /m);
  });

  it.each(["missing", "mismatch"] as const)("copies and verifies %s mirrors", (initial) => {
    const result = mirror(initial);
    expect(result.status).toBe(0);
    expect(result.stdout.match(/^copy .+$/gm)).toEqual(pairs.map(([source, dest]) => `copy ${dest} ${source}`));
  });

  it("fails if the copied image does not match the pin", () => {
    const result = mirror("missing", "wrong");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("digest mismatch");
  });

  it("covers every base-file image and the Caddy base image, each pinned by digest", () => {
    expect(list.status).toBe(0);
    const sources = pairs.map(([source]) => source);
    for (const image of ["postgres:18.6-bookworm", "rustfs/rustfs:1.0.1", "glitchtip/glitchtip:6.2.6", "caddy:2.10.2"]) {
      expect(sources.some((source) => source.startsWith(`${image}@sha256:`))).toBe(true);
    }
    for (const source of sources) expect(source).toMatch(/@sha256:[0-9a-f]{64}$/);
  });

  it("copies to the destinations the production overlay pulls, with the same digest", () => {
    const prod = readFileSync("compose.prod.yaml", "utf8");
    expect(pairs.some(([, dest]) => dest.endsWith("/base/caddy:2.10.2"))).toBe(true);
    for (const [source, dest] of pairs) {
      const digest = source.split("@")[1];
      expect(prod.includes(`/base/${dest.split("/base/")[1]}@${digest}`)).toBe(true);
    }
  });
});

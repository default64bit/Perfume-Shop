import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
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

  it("pushes runtime and tools images tagged only by the full commit SHA", () => {
    expect(workflow).toMatch(/target: runtime[\s\S]*?tags: \$\{\{ steps\.names\.outputs\.app \}\}:\$\{\{ github\.sha \}\}/);
    expect(workflow).toMatch(/target: tools[\s\S]*?tags: \$\{\{ steps\.names\.outputs\.tools \}\}:\$\{\{ github\.sha \}\}/);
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
    expect(workflow).not.toMatch(/secrets: inherit/);
    expect(workflow).not.toMatch(/build-args:|secrets:\s*\|/);
    expect(workflow.match(/secrets\.[A-Z_]+/g)).toEqual(["secrets.GITHUB_TOKEN"]);
  });

  it("copies the pinned base images to GHCR before building the release images", () => {
    expect(workflow).toContain('scripts/ops/copy-base-images.sh "${{ steps.names.outputs.base }}"');
    expect(workflow).toContain('echo "base=${repo}/base"');
    expect(workflow.indexOf("copy-base-images.sh")).toBeLessThan(workflow.indexOf("Build and push runtime image"));
  });
});

describe("copy-base-images.sh", () => {
  const prefix = "ghcr.io/default64bit/perfume-shop/base";
  const list = spawnSync("scripts/ops/copy-base-images.sh", ["--list", prefix], { encoding: "utf8" });
  const pairs = list.stdout.trim().split("\n").map((line) => line.split(" ") as [string, string]);

  it("covers every base-file image and the Caddy build bases, each pinned by digest", () => {
    expect(list.status).toBe(0);
    const sources = pairs.map(([source]) => source);
    for (const image of ["postgres:18.6-bookworm", "rustfs/rustfs:1.0.1", "glitchtip/glitchtip:6.2.6", "caddy:2.10.2-builder", "caddy:2.10.2"]) {
      expect(sources.some((source) => source.startsWith(`${image}@sha256:`))).toBe(true);
    }
    for (const source of sources) expect(source).toMatch(/@sha256:[0-9a-f]{64}$/);
  });

  it("copies to the destinations the production overlay pulls, with the same digest", () => {
    const prod = readFileSync("compose.prod.yaml", "utf8");
    // The xcaddy builder image is only a build stage (#399), not a runtime image.
    for (const [source, dest] of pairs.filter(([, d]) => !d.endsWith("-builder"))) {
      const digest = source.split("@")[1];
      expect(prod.includes(`/base/${dest.split("/base/")[1]}@${digest}`)).toBe(true);
    }
  });
});

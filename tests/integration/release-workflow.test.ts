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
});

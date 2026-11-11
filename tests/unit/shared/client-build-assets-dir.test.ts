// @vitest-environment node
import { describe, expect, it } from "vitest";
import { clientBuildAssetsDir } from "../../../shared/utils/client-build-assets-dir";

const SHA = "0123456789abcdef0123456789abcdef01234567";

describe("clientBuildAssetsDir", () => {
  it("puts a release's bundles under that commit so an immutable cache cannot reuse the URL", () => {
    expect(clientBuildAssetsDir(SHA)).toBe(`/_nuxt/${SHA}/`);
  });

  it("keeps the default directory when no full lowercase commit SHA is available", () => {
    for (const sha of [undefined, "", "main", SHA.slice(0, 7), SHA.toUpperCase(), `${SHA}/evil`, `../${SHA}`]) {
      expect(clientBuildAssetsDir(sha), String(sha)).toBe("/_nuxt/");
    }
  });
});

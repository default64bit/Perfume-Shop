// @vitest-environment node
import { describe, expect, it } from "vitest";
import { exposeTestCode } from "../../../server/utils/auth-config";

describe("exposeTestCode", () => {
  const envs = ["local", "test", "staging", "production", undefined];
  const providers = ["mock", "disabled", "real-vendor", "", undefined];

  it("is true only for the mock adapter in local or test, across every combination", () => {
    for (const env of envs) {
      for (const provider of providers) {
        const expected = provider === "mock" && (env === "local" || env === "test");
        expect(exposeTestCode(env, provider), `${env} + ${provider}`).toBe(expected);
      }
    }
  });
});

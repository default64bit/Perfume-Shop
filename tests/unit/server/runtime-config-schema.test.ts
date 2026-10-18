// @vitest-environment node
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { formatIssues, validateRuntimeConfig } from "../../../server/utils/runtime-config-schema";

const valid = (overrides: Record<string, unknown> = {}) => ({
  appEnv: "production",
  databaseUrl: "postgresql://app:s3cretValue@postgres:5432/shop",
  session: { password: randomBytes(24).toString("hex") },
  refundDestinationEncryptionKey: randomBytes(32).toString("base64"),
  ipHashSecret: randomBytes(24).toString("hex"),
  s3: {
    endpoint: "http://rustfs:9000",
    region: "us-east-1",
    accessKey: "app-key",
    secretKey: "app-secret",
    privateBucket: "private",
    publicBucket: "public",
  },
  sms: { provider: "real-vendor" },
  public: { siteUrl: "https://shop.test.ir", mediaBaseUrl: "https://media.test.ir/public" },
  ...overrides,
});

describe("validateRuntimeConfig", () => {
  it.each(["disabled", "mock", " mock ", ""])("rejects the %j SMS provider in production only", (provider) => {
    expect(validateRuntimeConfig(valid({ sms: { provider } })).map((i) => i.path)).toEqual(["sms.provider"]);
    expect(validateRuntimeConfig(valid({ sms: { provider }, appEnv: "local" }))).toEqual([]);
    expect(validateRuntimeConfig(valid({ sms: { provider }, appEnv: "staging" }))).toEqual([]);
  });

  it("accepts a complete production configuration", () => {
    expect(validateRuntimeConfig(valid())).toEqual([]);
  });

  it("reports every missing or short secret by key", () => {
    const issues = validateRuntimeConfig(valid({ session: { password: "short" }, ipHashSecret: "", databaseUrl: "" }));
    expect(issues.map((i) => i.path).sort()).toEqual(["databaseUrl", "databaseUrl", "ipHashSecret", "ipHashSecret", "session.password"].sort());
  });

  it("requires the refund encryption key to decode to exactly 32 bytes", () => {
    expect(validateRuntimeConfig(valid({ refundDestinationEncryptionKey: randomBytes(16).toString("base64") }))).toHaveLength(1);
    expect(validateRuntimeConfig(valid({ refundDestinationEncryptionKey: "not base64!!" }))).toHaveLength(1);
  });

  it("rejects .env.example placeholders only in production", () => {
    const placeholder = {
      session: { password: "replace-with-a-random-secret-at-least-32-characters-long" },
      ipHashSecret: "replace-with-a-random-secret-at-least-32-characters-long",
    };
    expect(validateRuntimeConfig(valid(placeholder)).map((i) => i.path).sort()).toEqual(["ipHashSecret", "session.password"]);
    expect(validateRuntimeConfig(valid({ ...placeholder, appEnv: "local" }))).toEqual([]);
  });

  it("never echoes configured values in its report", () => {
    const secretValue = "replace-with-super-secret-value-0123456789abcdef";
    const report = formatIssues(validateRuntimeConfig(valid({ session: { password: secretValue } })));
    expect(report).toContain("session.password");
    expect(report).not.toContain(secretValue);
  });

  it("flags an unknown environment flag", () => {
    expect(validateRuntimeConfig(valid({ appEnv: "prod" })).map((i) => i.path)).toEqual(["appEnv"]);
  });
});

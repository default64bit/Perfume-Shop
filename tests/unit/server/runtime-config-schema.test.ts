// @vitest-environment node
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SMS_TEMPLATE_CONFIG_KEYS } from "../../../shared/constants/notification-catalog";
import { formatIssues, validateRuntimeConfig } from "../../../server/utils/runtime-config-schema";

// Every OTP and order event has a Kavenegar template in both locales.
const smsTemplates = () =>
  Object.fromEntries(SMS_TEMPLATE_CONFIG_KEYS.map((key) => [key, { fa: `${key}-fa-id`, en: `${key}-en-id` }]));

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
  sms: { provider: "kavenegar", template: smsTemplates() },
  kavenegar: { apiKey: "kv-api-key-0123456789", timeoutMs: 10_000 },
  payment: { provider: "zarinpal" },
  zarinpal: { merchantId: "0190a000-0000-7000-8000-00000000abcd", sandbox: false, timeoutMs: 10_000 },
  public: { siteUrl: "https://shop.test.ir", mediaBaseUrl: "https://media.test.ir/public" },
  ...overrides,
});

describe("validateRuntimeConfig", () => {
  it.each(["disabled", "mock", " mock ", ""])("rejects the %j SMS provider in production only", (provider) => {
    expect(validateRuntimeConfig(valid({ sms: { provider, template: smsTemplates() } })).map((i) => i.path)).toEqual(["sms.provider"]);
    expect(validateRuntimeConfig(valid({ sms: { provider, template: smsTemplates() }, appEnv: "local" }))).toEqual([]);
    expect(validateRuntimeConfig(valid({ sms: { provider, template: smsTemplates() }, appEnv: "staging" }))).toEqual([]);
  });

  describe("the owner's mock-SMS opt-in (production)", () => {
    it.each([true, "true", " TRUE "])("accepts an explicit mock with the flag %j, with no Kavenegar key and no templates", (flag) => {
      expect(validateRuntimeConfig(valid({ sms: { provider: "mock", allowMockInProduction: flag }, kavenegar: undefined }))).toEqual([]);
    });

    it.each([false, "", "false", "1", undefined])("keeps refusing mock when the flag is %j", (flag) => {
      expect(validateRuntimeConfig(valid({ sms: { provider: "mock", allowMockInProduction: flag, template: smsTemplates() } })).map((i) => i.path)).toEqual(["sms.provider"]);
    });

    it.each(["disabled", ""])("keeps refusing the %j provider even with the flag", (provider) => {
      expect(validateRuntimeConfig(valid({ sms: { provider, allowMockInProduction: true, template: smsTemplates() } })).map((i) => i.path)).toEqual(["sms.provider"]);
    });

    it("still enforces the rest of the production configuration", () => {
      expect(validateRuntimeConfig(valid({ sms: { provider: "mock", allowMockInProduction: true }, payment: { provider: "mock" } })).map((i) => i.path)).toEqual(["payment.provider"]);
      expect(validateRuntimeConfig(valid({ sms: { provider: "mock", allowMockInProduction: true }, public: { siteUrl: "https://shop.example.com", mediaBaseUrl: "https://media.test.ir/public" } })).map((i) => i.path)).toEqual(["public.siteUrl"]);
    });

    it("does not change the real Kavenegar requirements when the flag is on but kavenegar is selected", () => {
      expect(validateRuntimeConfig(valid({ sms: { provider: "kavenegar", allowMockInProduction: true } })).length).toBe(SMS_TEMPLATE_CONFIG_KEYS.length);
    });
  });

  it("requires the Kavenegar API key and a supported provider in production", () => {
    expect(validateRuntimeConfig(valid({ kavenegar: { apiKey: "  ", timeoutMs: 10_000 } })).map((i) => i.path)).toEqual(["kavenegar.apiKey"]);
    expect(validateRuntimeConfig(valid({ kavenegar: undefined })).map((i) => i.path)).toEqual(["kavenegar.apiKey"]);
    expect(validateRuntimeConfig(valid({ sms: { provider: "real-vendor", template: smsTemplates() } })).map((i) => i.path)).toEqual(["sms.provider"]);
    expect(validateRuntimeConfig(valid({ appEnv: "local", sms: { provider: "kavenegar", template: smsTemplates() }, kavenegar: { apiKey: "", timeoutMs: 10_000 } }))).toEqual([]);
  });

  it("validates the Kavenegar timeout (1000 to 60000) everywhere it is set", () => {
    for (const timeoutMs of [999, 60_001, "abc", 1.5]) {
      expect(validateRuntimeConfig(valid({ appEnv: "local", kavenegar: { apiKey: "", timeoutMs } })).map((i) => i.path), String(timeoutMs)).toEqual(["kavenegar.timeoutMs"]);
    }
    for (const timeoutMs of [1_000, "30000", 60_000, ""]) {
      expect(validateRuntimeConfig(valid({ kavenegar: { apiKey: "kv-api-key-0123456789", timeoutMs } })), String(timeoutMs)).toEqual([]);
    }
  });

  it("requires the fa template of every SMS event in production, and never rejects an empty en slot", () => {
    const missing = validateRuntimeConfig(valid({ sms: { provider: "kavenegar", template: { ...smsTemplates(), orderShippedUntracked: { fa: "", en: "id" }, refundDetailsNeeded: { en: "id" } } } }));
    expect(missing.map((i) => i.path).sort()).toEqual(["sms.template.orderShippedUntracked.fa", "sms.template.refundDetailsNeeded.fa"]);
    const none = validateRuntimeConfig(valid({ sms: { provider: "kavenegar" } }));
    expect(none).toHaveLength(SMS_TEMPLATE_CONFIG_KEYS.length);
    const faOnly = Object.fromEntries(SMS_TEMPLATE_CONFIG_KEYS.map((key) => [key, { fa: `${key}Fa`, en: "" }]));
    expect(validateRuntimeConfig(valid({ sms: { provider: "kavenegar", template: faOnly } }))).toEqual([]);
  });

  it("does not require SMS templates outside production", () => {
    expect(validateRuntimeConfig(valid({ appEnv: "local", sms: { provider: "mock" } }))).toEqual([]);
    expect(validateRuntimeConfig(valid({ appEnv: "staging", sms: { provider: "mock" } }))).toEqual([]);
  });

  it("names the missing template by its configuration key and never echoes a configured value", () => {
    const report = formatIssues(validateRuntimeConfig(valid({ sms: { provider: "kavenegar", template: { ...smsTemplates(), orderPaid: { fa: "   ", en: "secret-template-id" }, otp: { fa: "x" } } } })));
    expect(report).toContain("sms.template.orderPaid.fa");
    expect(report).not.toContain("sms.template.otp");
    expect(report).not.toContain("secret-template-id");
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

  it("checks the key version and the previous keys, naming only the key (R7)", () => {
    const current = randomBytes(32).toString("base64");
    const old = randomBytes(32).toString("base64");
    expect(validateRuntimeConfig(valid({ refundDestinationEncryptionKey: current, refundDestinationEncryptionKeyVersion: "2", refundDestinationPreviousKeys: `1:${old}` }))).toEqual([]);
    expect(validateRuntimeConfig(valid({ refundDestinationEncryptionKeyVersion: "0" })).map((i) => i.path)).toEqual(["refundDestinationEncryptionKeyVersion"]);
    expect(validateRuntimeConfig(valid({ refundDestinationEncryptionKeyVersion: "two" })).map((i) => i.path)).toEqual(["refundDestinationEncryptionKeyVersion"]);
    const issues = validateRuntimeConfig(valid({ refundDestinationEncryptionKey: current, refundDestinationEncryptionKeyVersion: "2", refundDestinationPreviousKeys: `2:${old}` }));
    expect(issues.map((i) => i.path)).toEqual(["refundDestinationPreviousKeys"]);
    expect(JSON.stringify(issues)).not.toContain(old);
    expect(validateRuntimeConfig(valid({ refundDestinationPreviousKeys: "1:short" })).map((i) => i.path)).toEqual(["refundDestinationPreviousKeys"]);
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

describe("validateRuntimeConfig payment provider (payments spec, ADR-0021)", () => {
  const paths = (config: Record<string, unknown>) => validateRuntimeConfig(config).map((issue) => issue.path);

  it.each(["mock", " mock "])("refuses the %j payment adapter in production only", (provider) => {
    expect(paths(valid({ payment: { provider } }))).toEqual(["payment.provider"]);
    for (const appEnv of ["local", "test", "staging"]) expect(paths(valid({ payment: { provider }, appEnv }))).toEqual([]);
  });

  describe("the owner's mock-payment opt-in (production)", () => {
    const noMerchant = { zarinpal: undefined };

    it.each([true, "true", " TRUE "])("accepts an explicit mock with the flag %j and no merchant id", (flag) => {
      expect(paths(valid({ payment: { provider: "mock", allowMockInProduction: flag }, ...noMerchant }))).toEqual([]);
    });

    it.each([false, "", "false", "1", undefined])("keeps refusing mock when the flag is %j", (flag) => {
      expect(paths(valid({ payment: { provider: "mock", allowMockInProduction: flag } }))).toEqual(["payment.provider"]);
    });

    it("does not rescue a blank or unknown provider, or the sandbox flag", () => {
      expect(paths(valid({ payment: { provider: "", allowMockInProduction: true }, ...noMerchant }))).toEqual(["zarinpal.merchantId"]);
      expect(paths(valid({ payment: { provider: "stripe", allowMockInProduction: true } }))).toEqual(["payment.provider"]);
      expect(paths(valid({ payment: { provider: "mock", allowMockInProduction: true }, zarinpal: { merchantId: "", sandbox: true, timeoutMs: 10_000 } }))).toEqual(["zarinpal.sandbox"]);
    });
  });

  it("treats a blank provider as zarinpal in production, so it then needs the merchant id", () => {
    expect(paths(valid({ payment: { provider: "" } }))).toEqual([]);
    expect(paths(valid({ payment: { provider: "" }, zarinpal: { merchantId: "", sandbox: false, timeoutMs: 10_000 } }))).toEqual(["zarinpal.merchantId"]);
  });

  it("refuses an unknown payment provider in production", () => {
    expect(paths(valid({ payment: { provider: "stripe" } }))).toEqual(["payment.provider"]);
  });

  it.each([true, "true", "TRUE", "1", 1])("refuses the Zarinpal sandbox flag %j in production, and allows it elsewhere", (sandbox) => {
    const zarinpal = { merchantId: "0190a000-0000-7000-8000-00000000abcd", sandbox, timeoutMs: 10_000 };
    expect(paths(valid({ zarinpal }))).toEqual(["zarinpal.sandbox"]);
    for (const appEnv of ["local", "test", "staging"]) expect(paths(valid({ zarinpal, appEnv }))).toEqual([]);
  });

  it.each([false, "false", "0", "", 0, undefined])("accepts the sandbox flag %j in production", (sandbox) => {
    expect(paths(valid({ zarinpal: { merchantId: "0190a000-0000-7000-8000-00000000abcd", sandbox, timeoutMs: 10_000 } }))).toEqual([]);
  });

  it.each(["", "   ", "not-a-uuid", "0190a000-0000-7000-8000-00000000abc"])("requires a merchant id in production: refuses %j", (merchantId) => {
    expect(paths(valid({ zarinpal: { merchantId, sandbox: false, timeoutMs: 10_000 } }))).toEqual(["zarinpal.merchantId"]);
  });

  it("never needs Zarinpal or a merchant id outside production", () => {
    for (const appEnv of ["local", "test", "staging"]) {
      expect(paths(valid({ appEnv, payment: { provider: "" }, zarinpal: undefined }))).toEqual([]);
      expect(paths(valid({ appEnv, payment: undefined, zarinpal: { merchantId: "" } }))).toEqual([]);
      expect(paths(valid({ appEnv, payment: { provider: "mock" }, zarinpal: { merchantId: "", sandbox: true, timeoutMs: 10_000 } }))).toEqual([]);
    }
  });

  it("accepts a timeout between 1 and 60 seconds, as a number or numeric text, and reports others by key in every environment", () => {
    for (const timeoutMs of [1_000, 10_000, 60_000, "10000"]) expect(paths(valid({ zarinpal: { merchantId: "0190a000-0000-7000-8000-00000000abcd", sandbox: false, timeoutMs } }))).toEqual([]);
    for (const timeoutMs of [0, 999, 60_001, -5, 1.5, "soon", null]) {
      expect(paths(valid({ zarinpal: { merchantId: "0190a000-0000-7000-8000-00000000abcd", sandbox: false, timeoutMs } })), String(timeoutMs)).toEqual(["zarinpal.timeoutMs"]);
      expect(paths(valid({ appEnv: "local", zarinpal: { merchantId: "", sandbox: false, timeoutMs } })), String(timeoutMs)).toEqual(["zarinpal.timeoutMs"]);
    }
  });

  it("never echoes the merchant id or any configured value in an issue message", () => {
    const secret = "11111111-2222-3333-4444-555555555555";
    const issues = validateRuntimeConfig(valid({ payment: { provider: "mock" }, zarinpal: { merchantId: secret, sandbox: true, timeoutMs: 10_000 } }));
    expect(issues.length).toBeGreaterThan(0);
    expect(JSON.stringify(issues)).not.toContain(secret);
    expect(formatIssues(issues)).not.toContain(secret);
  });

  it("accepts zibal in production with an opaque merchant id and no Zarinpal credentials, and refuses blank or test merchant ids", () => {
    const zibalProd = valid({
      payment: { provider: "zibal" },
      zarinpal: { merchantId: "", sandbox: false, timeoutMs: 10_000 },
      zibal: { merchantId: "opaque-zibal-merchant-999", maxAmountToman: "", timeoutMs: 10_000 },
    });
    expect(paths(zibalProd)).toEqual([]);

    for (const merchantId of ["", "   ", "zibal", "ZIBAL", "has space"]) {
      expect(
        paths(valid({ payment: { provider: "zibal" }, zarinpal: { merchantId: "", sandbox: false, timeoutMs: 10_000 }, zibal: { merchantId, maxAmountToman: "", timeoutMs: 10_000 } })),
        merchantId,
      ).toEqual(["zibal.merchantId"]);
    }

    // Optional lowered ceiling must be an integer within 1,000–100,000,000 Toman
    expect(paths(valid({ payment: { provider: "zibal" }, zarinpal: { merchantId: "", sandbox: false, timeoutMs: 10_000 }, zibal: { merchantId: "opaque-zibal-merchant-999", maxAmountToman: "50000000", timeoutMs: 10_000 } }))).toEqual([]);
    for (const badCap of ["999", "100000001", "5000.5", "abc", "-1"]) {
      expect(
        paths(valid({ payment: { provider: "zibal" }, zarinpal: { merchantId: "", sandbox: false, timeoutMs: 10_000 }, zibal: { merchantId: "opaque-zibal-merchant-999", maxAmountToman: badCap, timeoutMs: 10_000 } })),
        badCap,
      ).toEqual(["zibal.maxAmountToman"]);
    }
  });
});

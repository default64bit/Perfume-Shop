import { z } from "zod";
import { SMS_TEMPLATE_CONFIG_KEYS } from "../../shared/constants/notification-catalog";
import { parseKavenegarTimeout } from "../notifications/kavenegar";
import { allowMockSmsInProduction } from "../notifications/providers";
import { parseFieldKeys } from "./field-encryption";
import { allowMockPaymentInProduction, effectivePaymentProvider, isSandboxFlag, isValidZibalMerchantId, isZibalTestMerchantId, MERCHANT_ID_PATTERN, parseZarinpalTimeout, parseZibalMaxAmountToman, parseZibalTimeout } from "../payments/config";

// Startup validation of server runtime configuration (ADR-0014). Pure and side-effect free so it can
// be unit tested; `server/plugins/validate-env.ts` decides whether issues are fatal. Issue messages
// name the failing key only and never echo a configured value.

// Placeholder markers from `.env.example`: valid for local development, never for production.
const PLACEHOLDER_PATTERN = /change-me|replace-with|example\.com/i;

const nonEmpty = z.string().trim().min(1, "is required");
const secret = nonEmpty.min(32, "must be at least 32 characters");
const url = nonEmpty.url("must be a valid URL");

const base64Key32 = nonEmpty.refine(
  (value) => /^[A-Za-z0-9+/]+={0,2}$/.test(value) && Buffer.from(value, "base64").length === 32,
  "must be base64 that decodes to exactly 32 bytes",
);

export const runtimeConfigSchema = z.object({
  appEnv: z.enum(["local", "test", "staging", "production"]),
  databaseUrl: nonEmpty.regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL"),
  session: z.object({ password: secret }),
  refundDestinationEncryptionKey: base64Key32,
  // The key version (1 to 255, default 1) and the earlier keys that may only decrypt (`version:base64`, comma-separated).
  refundDestinationEncryptionKeyVersion: z.union([z.string(), z.number()]).optional(),
  refundDestinationPreviousKeys: z.string().optional(),
  ipHashSecret: secret,
  s3: z.object({
    endpoint: url,
    region: nonEmpty,
    accessKey: nonEmpty,
    secretKey: nonEmpty,
    privateBucket: nonEmpty,
    publicBucket: nonEmpty,
  }),
  public: z.object({ siteUrl: url, mediaBaseUrl: url }),
});

export type RuntimeConfigIssue = { path: string; message: string };

function stringLeaves(value: unknown, prefix: string[] = []): { path: string[]; value: string }[] {
  if (typeof value === "string") return [{ path: prefix, value }];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) => stringLeaves(child, [...prefix, key]));
  }
  return [];
}

export function validateRuntimeConfig(config: unknown): RuntimeConfigIssue[] {
  const parsed = runtimeConfigSchema.safeParse(config);
  const issues: RuntimeConfigIssue[] = parsed.success
    ? []
    : parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));

  const appEnv = (config as { appEnv?: unknown } | null)?.appEnv;
  issues.push(...validateFieldKeys(config));
  issues.push(...validatePaymentConfig(config, appEnv));
  const kavenegarTimeout = (config as { kavenegar?: { timeoutMs?: unknown } } | null)?.kavenegar?.timeoutMs;
  if (kavenegarTimeout !== undefined && kavenegarTimeout !== "" && parseKavenegarTimeout(kavenegarTimeout) === null) {
    issues.push({ path: "kavenegar.timeoutMs", message: "must be a whole number of milliseconds between 1000 and 60000" });
  }
  if (appEnv === "production") {
    // OTP and order SMS are required in production, so the disabled and mock adapters are refused.
    // The one exception is the owner's explicit opt-in (`sms.allowMockInProduction`) for an explicit `mock`: it needs
    // neither the Kavenegar key nor the templates, and `disabled` or a blank provider stay refused.
    const sms = (config as { sms?: { provider?: unknown; allowMockInProduction?: unknown } }).sms;
    const provider = String(sms?.provider || "disabled").trim() || "disabled";
    const mockOptIn = provider === "mock" && allowMockSmsInProduction(sms?.allowMockInProduction);
    if (mockOptIn) {
      // Accepted; validate-env.ts prints the loud warning.
    } else if (provider === "disabled" || provider === "mock") {
      issues.push({ path: "sms.provider", message: "a real SMS provider is required in production" });
    } else if (provider !== "kavenegar") {
      issues.push({ path: "sms.provider", message: "must be a supported SMS provider (kavenegar)" });
    } else {
      const apiKey = (config as { kavenegar?: { apiKey?: unknown } }).kavenegar?.apiKey;
      if (typeof apiKey !== "string" || !apiKey.trim()) issues.push({ path: "kavenegar.apiKey", message: "is required in production" });
    }
    if (!mockOptIn) issues.push(...validateSmsTemplates(config));
    for (const leaf of stringLeaves(config)) {
      if (PLACEHOLDER_PATTERN.test(leaf.value)) {
        issues.push({
          path: leaf.path.join("."),
          message: "still contains a placeholder value; production needs a real value",
        });
      }
    }
  }
  return issues;
}

/** The key version and the previous keys, checked together with the current key; messages name the key only. */
function validateFieldKeys(config: unknown): RuntimeConfigIssue[] {
  const value = (config ?? {}) as { refundDestinationEncryptionKey?: unknown; refundDestinationEncryptionKeyVersion?: unknown; refundDestinationPreviousKeys?: unknown };
  // A missing or malformed current key is already reported by the schema.
  if (typeof value.refundDestinationEncryptionKey !== "string" || !base64Key32.safeParse(value.refundDestinationEncryptionKey).success) return [];
  try {
    parseFieldKeys({
      key: value.refundDestinationEncryptionKey,
      ...(typeof value.refundDestinationEncryptionKeyVersion === "string" || typeof value.refundDestinationEncryptionKeyVersion === "number" ? { version: value.refundDestinationEncryptionKeyVersion } : {}),
      ...(typeof value.refundDestinationPreviousKeys === "string" ? { previousKeys: value.refundDestinationPreviousKeys } : {}),
    });
    return [];
  } catch {
    const keys = typeof value.refundDestinationPreviousKeys === "string" && value.refundDestinationPreviousKeys.trim() !== "";
    return [
      keys
        ? { path: "refundDestinationPreviousKeys", message: "must be a comma-separated list of version:base64 keys (32 bytes each, versions 1 to 255, none equal to the current version)" }
        : { path: "refundDestinationEncryptionKeyVersion", message: "must be a whole number from 1 to 255" },
    ];
  }
}

/**
 * Production sends OTP and every order SMS, so each event needs its `fa` provider template
 * (`NUXT_SMS_TEMPLATE_<EVENT>_FA`); a missing or blank one is reported by key, never sending a different event's
 * template in its place. An empty `en` slot is the one allowed fallback (to the same event's `fa` template) and is
 * warned about at startup, not rejected. Messages name the key only.
 */
function validateSmsTemplates(config: unknown): RuntimeConfigIssue[] {
  const templates = ((config ?? {}) as { sms?: { template?: Record<string, Record<string, unknown> | undefined> } }).sms?.template ?? {};
  const issues: RuntimeConfigIssue[] = [];
  for (const key of SMS_TEMPLATE_CONFIG_KEYS) {
    const value = templates[key]?.fa;
    if (typeof value !== "string" || !value.trim()) issues.push({ path: `sms.template.${key}.fa`, message: "is required in production" });
  }
  return issues;
}

/**
 * Payment provider configuration (payments spec, ADR-0021). The timeout is checked everywhere it is
 * set; everything else only in production, where the dev adapter, the sandbox and a missing or
 * malformed merchant id are refused. Outside production nothing about Zarinpal is required, so
 * startup, readiness and CI never depend on it. Messages name the key only.
 */
function validatePaymentConfig(config: unknown, appEnv: unknown): RuntimeConfigIssue[] {
  const issues: RuntimeConfigIssue[] = [];
  const { payment, zarinpal, zibal } = (config ?? {}) as {
    payment?: { provider?: unknown; allowMockInProduction?: unknown };
    zarinpal?: { merchantId?: unknown; sandbox?: unknown; timeoutMs?: unknown };
    zibal?: { merchantId?: unknown; maxAmountToman?: unknown; timeoutMs?: unknown };
  };

  if (zarinpal && zarinpal.timeoutMs !== undefined && zarinpal.timeoutMs !== "" && parseZarinpalTimeout(zarinpal.timeoutMs) === null) {
    issues.push({ path: "zarinpal.timeoutMs", message: "must be a whole number of milliseconds between 1000 and 60000" });
  }
  if (zibal && zibal.timeoutMs !== undefined && zibal.timeoutMs !== "" && parseZibalTimeout(zibal.timeoutMs) === null) {
    issues.push({ path: "zibal.timeoutMs", message: "must be a whole number of milliseconds between 1000 and 60000" });
  }
  if (zibal && parseZibalMaxAmountToman(zibal.maxAmountToman) === null) {
    issues.push({ path: "zibal.maxAmountToman", message: "must be an integer between 1000 and 100000000 Toman" });
  }
  if (appEnv !== "production") return issues;

  const provider = effectivePaymentProvider(typeof payment?.provider === "string" ? payment.provider : "", "production");
  // The owner's opt-in (`payment.allowMockInProduction`) accepts an explicit `mock`; it needs no merchant id. A blank
  // provider is `zarinpal` here and an unknown name stays refused.
  if (provider === "mock" && allowMockPaymentInProduction(payment?.allowMockInProduction)) {
    if (isSandboxFlag(zarinpal?.sandbox)) issues.push({ path: "zarinpal.sandbox", message: "the Zarinpal sandbox is refused in production" });
    return issues;
  }
  if (provider === "mock") issues.push({ path: "payment.provider", message: "the mock payment adapter is refused in production" });
  else if (provider !== "zarinpal" && provider !== "zibal") issues.push({ path: "payment.provider", message: "must be a supported payment provider (zarinpal or zibal)" });
  if (isSandboxFlag(zarinpal?.sandbox)) issues.push({ path: "zarinpal.sandbox", message: "the Zarinpal sandbox is refused in production" });
  if (provider === "zarinpal") {
    const merchantId = typeof zarinpal?.merchantId === "string" ? zarinpal.merchantId.trim() : "";
    if (!merchantId) issues.push({ path: "zarinpal.merchantId", message: "is required in production" });
    else if (!MERCHANT_ID_PATTERN.test(merchantId)) issues.push({ path: "zarinpal.merchantId", message: "must be a merchant id (a UUID)" });
  }
  if (provider === "zibal") {
    const merchantId = typeof zibal?.merchantId === "string" ? zibal.merchantId.trim() : "";
    if (!merchantId) issues.push({ path: "zibal.merchantId", message: "is required in production" });
    else if (isZibalTestMerchantId(merchantId)) issues.push({ path: "zibal.merchantId", message: "the Zibal test merchant id is refused in production" });
    else if (!isValidZibalMerchantId(merchantId)) issues.push({ path: "zibal.merchantId", message: "must be a valid opaque merchant id without whitespace or control characters" });
  }
  return issues;
}

export function formatIssues(issues: RuntimeConfigIssue[]): string {
  return issues.map((issue) => `  - ${issue.path || "(root)"}: ${issue.message}`).join("\n");
}

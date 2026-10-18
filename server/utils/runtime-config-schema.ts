import { z } from "zod";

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
  if (appEnv === "production") {
    // OTP and order SMS are required in production, so the disabled and mock adapters are refused.
    const provider = String((config as { sms?: { provider?: unknown } }).sms?.provider || "disabled").trim() || "disabled";
    if (provider === "disabled" || provider === "mock") {
      issues.push({ path: "sms.provider", message: "a real SMS provider is required in production" });
    }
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

export function formatIssues(issues: RuntimeConfigIssue[]): string {
  return issues.map((issue) => `  - ${issue.path || "(root)"}: ${issue.message}`).join("\n");
}

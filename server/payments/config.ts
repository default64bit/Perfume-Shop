import { TOPUP_LIMITS } from "../../shared/constants/payments";

// Payment-provider configuration (payments spec "Zarinpal request, verification and result mapping";
// ADR-0014). Pure and dependency-free so startup validation and the adapters read it one way. The
// merchant id is a server-only secret: nothing here ever returns it in a message.

export const PAYMENT_PROVIDER_NAMES = ["mock", "zarinpal", "zibal"] as const;

export const DEFAULT_ZARINPAL_TIMEOUT_MS = 10_000;
export const ZARINPAL_TIMEOUT_RANGE_MS = { min: 1_000, max: 60_000 } as const;
export const DEFAULT_ZIBAL_TIMEOUT_MS = 10_000;
export const ZIBAL_TIMEOUT_RANGE_MS = { min: 1_000, max: 60_000 } as const;

/** A Zarinpal merchant id is a UUID (the sandbox accepts any UUID). */
export const MERCHANT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The payment adapter actually in effect. An unset or blank `NUXT_PAYMENT_PROVIDER` means the dev
 * adapter (`mock`) in `local` and `test` and `zarinpal` everywhere else; an explicit value always
 * wins. This is the one place the default is decided.
 */
export function effectivePaymentProvider(name: string | undefined | null, appEnv: string | undefined): string {
  const selected = String(name ?? "").trim().toLowerCase();
  if (selected) return selected;
  return appEnv === "local" || appEnv === "test" ? "mock" : "zarinpal";
}

/** `NUXT_ZARINPAL_SANDBOX`: environment text arrives as a string; only explicit true-ish values switch it on. */
export function isSandboxFlag(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  return typeof value === "string" && ["true", "1", "yes", "on"].includes(value.trim().toLowerCase());
}

/**
 * `NUXT_PAYMENT_ALLOW_MOCK_IN_PRODUCTION`: the owner's explicit, temporary opt-in to start production without a
 * gateway (decision log, "Mock payments in production"). Only the literal `true` (boolean or string) turns it on.
 */
export function allowMockPaymentInProduction(value: unknown): boolean {
  return value === true || (typeof value === "string" && value.trim().toLowerCase() === "true");
}

/** The loud startup line for the opt-in: the adapter is inert, so no payment can start or settle. */
export const MOCK_PAYMENT_PRODUCTION_WARNING =
  "NUXT_PAYMENT_ALLOW_MOCK_IN_PRODUCTION is on: no payment gateway is configured in production. Every payment start is refused, so shoppers cannot pay and wallets cannot be topped up. Set NUXT_PAYMENT_PROVIDER=zarinpal with a merchant id and remove the flag before launch.";

/** The timeout in milliseconds, or null when it is not a whole number inside the allowed range. */
export function parseZarinpalTimeout(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  return Number.isInteger(parsed) && parsed >= ZARINPAL_TIMEOUT_RANGE_MS.min && parsed <= ZARINPAL_TIMEOUT_RANGE_MS.max ? parsed : null;
}

export interface ZarinpalSettings {
  merchantId: string;
  sandbox: boolean;
  timeoutMs: number;
}

/** The Zarinpal settings from runtime config, with the documented defaults (no sandbox, 10 s). Never throws. */
export function zarinpalSettings(config: { zarinpal?: { merchantId?: unknown; sandbox?: unknown; timeoutMs?: unknown } } | undefined): ZarinpalSettings {
  const raw = config?.zarinpal;
  return {
    merchantId: typeof raw?.merchantId === "string" ? raw.merchantId.trim() : "",
    sandbox: isSandboxFlag(raw?.sandbox),
    timeoutMs: raw?.timeoutMs === undefined || raw.timeoutMs === "" ? DEFAULT_ZARINPAL_TIMEOUT_MS : (parseZarinpalTimeout(raw.timeoutMs) ?? DEFAULT_ZARINPAL_TIMEOUT_MS),
  };
}

/** `NUXT_ZIBAL_TIMEOUT_MS`: whole milliseconds within 1,000–60,000, or null when invalid. */
export function parseZibalTimeout(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  return Number.isInteger(parsed) && parsed >= ZIBAL_TIMEOUT_RANGE_MS.min && parsed <= ZIBAL_TIMEOUT_RANGE_MS.max ? parsed : null;
}

/**
 * `NUXT_ZIBAL_MAX_AMOUNT_TOMAN`: optional lower merchant ceiling in integer Toman within the shop
 * range (1,000–100,000,000). Blank or unset defaults to 100,000,000; an invalid non-blank value returns null.
 */
export function parseZibalMaxAmountToman(value: unknown): number | null {
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) return TOPUP_LIMITS.maxToman;
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  return Number.isInteger(parsed) && parsed >= TOPUP_LIMITS.minToman && parsed <= TOPUP_LIMITS.maxToman ? parsed : null;
}

export interface ZibalSettings {
  merchantId: string;
  maxAmountToman: number;
  timeoutMs: number;
}

/** Zibal's public test merchant id (`zibal`); refused in production. */
export function isZibalTestMerchantId(merchantId: string): boolean {
  return merchantId.trim().toLowerCase() === "zibal";
}

/**
 * Valid opaque Zibal merchant identifier: non-empty without whitespace or control characters.
 * Does not impose Zarinpal UUID rules.
 */
// eslint-disable-next-line no-control-regex
const ZIBAL_MERCHANT_PATTERN = /^[^\s\u0000-\u001f\u007f-\u009f]{1,128}$/;
export function isValidZibalMerchantId(merchantId: string): boolean {
  return ZIBAL_MERCHANT_PATTERN.test(merchantId.trim());
}

/** The Zibal settings from runtime config, with documented defaults (100,000,000 Toman cap, 10 s timeout). Never throws. */
export function zibalSettings(config: { zibal?: { merchantId?: unknown; maxAmountToman?: unknown; timeoutMs?: unknown } } | undefined): ZibalSettings {
  const raw = config?.zibal;
  return {
    merchantId: typeof raw?.merchantId === "string" ? raw.merchantId.trim() : "",
    maxAmountToman: parseZibalMaxAmountToman(raw?.maxAmountToman) ?? TOPUP_LIMITS.maxToman,
    timeoutMs: raw?.timeoutMs === undefined || raw.timeoutMs === "" ? DEFAULT_ZIBAL_TIMEOUT_MS : (parseZibalTimeout(raw.timeoutMs) ?? DEFAULT_ZIBAL_TIMEOUT_MS),
  };
}

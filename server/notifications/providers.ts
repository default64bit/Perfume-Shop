import type { Locale } from "../../shared/constants/database-enums";
import { createKavenegarProvider, type KavenegarSettings } from "./kavenegar";

// Result of one delivery attempt. `category` is the only failure detail ever persisted: never provider messages,
// recipients, tokens or credentials. `retryAfterSeconds` is a provider's own "try again in" hint (such as Telegram's
// 429): the worker waits at least that long, never less than its backoff, and it never counts as an extra attempt.
export type DeliveryResult = { ok: true } | { ok: false; permanent: boolean; category: string; retryAfterSeconds?: number };

export interface SmsMessage {
  eventKey: string;
  locale: Locale;
  recipient: string;
  /** At most three provider-template token values, in the configured order. Never an OTP code in outbox payloads. */
  tokens: string[];
}

/** Stable provider-agnostic contract; the vendor (or a future in-house renderer) is chosen by configuration. */
export interface SmsProvider {
  send(message: SmsMessage): Promise<DeliveryResult>;
}

const notConfigured = (): DeliveryResult => ({ ok: false, permanent: true, category: "channel_not_configured" });

export const disabledSmsProvider: SmsProvider = { send: async () => notConfigured() };

/** The dev adapter (`mock`): the local/test default. Accepts every message and logs only the semantic event key, never recipient or tokens. */
export function createMockSmsProvider(log: (line: Record<string, unknown>) => void): SmsProvider {
  return {
    send: async (message) => {
      log({ event: "mock_sms_accepted", eventKey: message.eventKey, locale: message.locale });
      return { ok: true };
    },
  };
}

/**
 * The adapter name actually in effect. An unset or blank `NUXT_SMS_PROVIDER` means the dev adapter
 * (`mock`) in `local` and `test`, and `disabled` everywhere else; an explicit value always wins.
 * This is the one place the default is decided.
 */
export function effectiveSmsProvider(name: string | undefined, appEnv: string | undefined): string {
  const selected = (name ?? "").trim();
  if (selected) return selected;
  return appEnv === "local" || appEnv === "test" ? "mock" : "disabled";
}

/** A one-line startup hint (no secrets) when local/test would silently fail to send codes. */
export function smsStartupWarning(effective: string, appEnv: string | undefined): string | null {
  if (effective === "disabled" && (appEnv === "local" || appEnv === "test")) {
    return "SMS provider is disabled: sign-in cannot send codes. Set NUXT_SMS_PROVIDER=mock (the dev adapter) in .env.";
  }
  return null;
}

/**
 * `NUXT_SMS_ALLOW_MOCK_IN_PRODUCTION`: the owner's explicit, temporary opt-in to run the mock adapter in production
 * (decision log, "Mock SMS in production"). Only the literal `true` (boolean or string) turns it on.
 */
export function allowMockSmsInProduction(value: unknown): boolean {
  return value === true || (typeof value === "string" && value.trim().toLowerCase() === "true");
}

/** The loud startup line for the opt-in: nobody can sign in, because mock sends nothing and never returns the code in production. */
export const MOCK_SMS_PRODUCTION_WARNING =
  "NUXT_SMS_ALLOW_MOCK_IN_PRODUCTION is on: the mock SMS adapter is active in production. No SMS or OTP is delivered, so shoppers and admins cannot sign in. Configure kavenegar and remove the flag before launch.";

export interface SmsProviderOptions {
  /** Required to select `kavenegar`; read from the runtime config (app) or the environment (worker). */
  kavenegar?: KavenegarSettings;
  /** Owner opt-in that lets an explicit `mock` run in production; `disabled` and a blank setting stay refused. */
  allowMockInProduction?: boolean;
  fetch?: typeof fetch;
}

export function resolveSmsProvider(
  name: string | undefined,
  appEnv: string | undefined,
  log: (line: Record<string, unknown>) => void,
  options: SmsProviderOptions = {},
): SmsProvider {
  const selected = effectiveSmsProvider(name, appEnv);
  const mockOptIn = selected === "mock" && options.allowMockInProduction === true;
  if (appEnv === "production" && (selected === "disabled" || selected === "mock") && !mockOptIn) {
    throw new Error("A real SMS provider must be configured in production; disabled/mock adapters are not allowed.");
  }
  if (selected === "disabled") return disabledSmsProvider;
  if (selected === "mock") return createMockSmsProvider(log);
  if (selected === "kavenegar") {
    if (!options.kavenegar) throw new Error("NUXT_SMS_PROVIDER=kavenegar needs the Kavenegar settings.");
    return createKavenegarProvider(options.kavenegar, { log, fetch: options.fetch });
  }
  throw new Error(`Unknown NUXT_SMS_PROVIDER "${selected}". Supported: kavenegar (production), mock (local/test), disabled.`);
}

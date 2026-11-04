import { LOCALES, type Locale } from "../../shared/constants/database-enums";
import { SMS_TEMPLATES, SMS_TEMPLATE_CONFIG_KEYS, smsTemplateEnvName, type SmsEventKey, type SmsTemplateConfigKey } from "../../shared/constants/notification-catalog";
import type { DeliveryResult, SmsMessage, SmsProvider } from "./providers";

// The Kavenegar adapter behind the provider-agnostic SmsProvider contract (notifications spec "Production SMS
// provider: Kavenegar"). `verify/lookup` templates only, on plain `fetch` (no SDK). The API key sits in the
// request URL path, so the URL exists only inside `send`: it is never logged, returned, or attached to an error.
// Every failure leaves this file as a short category plus a permanent/transient class, never as provider text.

export const KAVENEGAR_HOST = "https://api.kavenegar.com";
export const DEFAULT_KAVENEGAR_TIMEOUT_MS = 10_000;
export const KAVENEGAR_TIMEOUT_RANGE_MS = { min: 1_000, max: 60_000 } as const;
export const OTP_EVENT = "otp";
const TOKEN_MAX_LENGTH = 100;
const TRACKING_PATTERN = /^[A-Za-z0-9]+$/;

/** Permanent: that one message fails (spec "Error classes"). */
const PERMANENT_CODES = new Set([400, 404, 405, 406, 411, 413, 414, 422, 428, 431, 432]);
/** Transient and owner-fixable account-level codes: retried, and logged at error level with the category only. */
const ACCOUNT_CODES = new Set([401, 403, 407, 416, 418, 424, 426, 427, 429, 501]);
/** Other transient codes (402, 409, 451) retry without an error-level log. */

export type KavenegarTemplates = Partial<Record<SmsTemplateConfigKey, Partial<Record<Locale, string | undefined>> | undefined>>;

export interface KavenegarSettings {
  apiKey: string;
  timeoutMs: number;
  templates: KavenegarTemplates;
}

/** The timeout in milliseconds, or null when it is not a whole number inside the allowed range. */
export function parseKavenegarTimeout(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  return Number.isInteger(parsed) && parsed >= KAVENEGAR_TIMEOUT_RANGE_MS.min && parsed <= KAVENEGAR_TIMEOUT_RANGE_MS.max ? parsed : null;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Settings from the environment, as the notification worker reads them. Never throws. */
export function kavenegarSettingsFromEnv(env: Record<string, string | undefined>): KavenegarSettings {
  const templates: KavenegarTemplates = {};
  for (const key of SMS_TEMPLATE_CONFIG_KEYS) {
    templates[key] = Object.fromEntries(LOCALES.map((locale) => [locale, text(env[smsTemplateEnvName(key, locale)])])) as Partial<Record<Locale, string>>;
  }
  const timeout = env.NUXT_KAVENEGAR_TIMEOUT_MS;
  return {
    apiKey: text(env.NUXT_KAVENEGAR_API_KEY),
    timeoutMs: timeout === undefined || timeout.trim() === "" ? DEFAULT_KAVENEGAR_TIMEOUT_MS : (parseKavenegarTimeout(timeout) ?? DEFAULT_KAVENEGAR_TIMEOUT_MS),
    templates,
  };
}

/** Settings from the Nuxt runtime config, as the app reads them. Never throws. */
export function kavenegarSettingsFromConfig(config: { kavenegar?: { apiKey?: unknown; timeoutMs?: unknown }; sms?: { template?: KavenegarTemplates } } | undefined): KavenegarSettings {
  const raw = config?.kavenegar;
  return {
    apiKey: text(raw?.apiKey),
    timeoutMs: raw?.timeoutMs === undefined || raw.timeoutMs === "" ? DEFAULT_KAVENEGAR_TIMEOUT_MS : (parseKavenegarTimeout(raw.timeoutMs) ?? DEFAULT_KAVENEGAR_TIMEOUT_MS),
    templates: config?.sms?.template ?? {},
  };
}

/**
 * One startup warning per empty `en` slot: that event is sent with its `fa` template in an English order. Each line
 * names the variable only. Applies only to a real vendor adapter, which is the only one that uses template slots.
 */
export function emptyEnglishSlotWarnings(templates: KavenegarTemplates): string[] {
  return SMS_TEMPLATE_CONFIG_KEYS.filter((key) => !text(templates[key]?.en)).map(
    (key) => `${smsTemplateEnvName(key, "en")} is empty: English messages for this event are sent with the Persian template (${smsTemplateEnvName(key, "fa")}).`,
  );
}

function configKeyFor(eventKey: string): SmsTemplateConfigKey | null {
  if (eventKey === OTP_EVENT) return "otp";
  return eventKey in SMS_TEMPLATES ? SMS_TEMPLATES[eventKey as SmsEventKey].configKey : null;
}

/** The expected token count for an event; OTP takes exactly the code. */
function expectedTokens(eventKey: string): number {
  return eventKey === OTP_EVENT ? 1 : SMS_TEMPLATES[eventKey as SmsEventKey].tokens.length;
}

/** `+989121234567` to the local `09121234567` Kavenegar takes; anything else is not sent. */
function receptorOf(recipient: string): string | null {
  const match = /^\+989(\d{9})$/.exec(recipient);
  return match ? `09${match[1]}` : null;
}

/** Kavenegar rejects tokens that are empty, over 100 characters, or contain spaces, `_`, line breaks or separators. */
const tokenIsValid = (token: string): boolean => token.length > 0 && token.length <= TOKEN_MAX_LENGTH && !/[\s_]/.test(token);

const isAbort = (error: unknown): boolean => error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");

export function createKavenegarProvider(settings: KavenegarSettings, deps: { fetch?: typeof fetch; log?: (line: Record<string, unknown>) => void } = {}): SmsProvider {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) throw new Error("The Kavenegar API key is not configured.");
  const doFetch = deps.fetch ?? globalThis.fetch;
  const log = deps.log ?? (() => {});

  /** Which template slot (and tokens) to use: `en` falls back to `fa` when empty; an untrackable shipped code uses the untracked template. */
  function plan(message: SmsMessage): { template: string; tokens: string[] } | { failure: string } {
    let eventKey = message.eventKey;
    let tokens = message.tokens.map((token) => String(token));
    if (configKeyFor(eventKey) === null) return { failure: "unknown_event" };
    if (tokens.length !== expectedTokens(eventKey)) return { failure: "invalid_tokens" };

    if (eventKey === "order.shipped") {
      // The code goes out with its whitespace removed. If anything but letters and digits remains, the template
      // without a tracking code is sent instead of a message Kavenegar would reject.
      const code = (tokens[1] ?? "").replace(/\s+/g, "");
      if (TRACKING_PATTERN.test(code) && code.length <= TOKEN_MAX_LENGTH) tokens = [tokens[0]!, code];
      else {
        eventKey = "order.shipped_untracked";
        tokens = [tokens[0]!];
      }
    }
    if (!tokens.every(tokenIsValid)) return { failure: "invalid_token" };

    const slots = settings.templates[configKeyFor(eventKey)!];
    const template = text(slots?.[message.locale]) || text(slots?.fa);
    return template ? { template, tokens } : { failure: "template_missing" };
  }

  return {
    async send(message: SmsMessage): Promise<DeliveryResult> {
      // OTP is never retried (the shopper resends), so a failure of it is always final for this attempt.
      const isOtp = message.eventKey === OTP_EVENT;
      const fail = (permanent: boolean, category: string): DeliveryResult => ({ ok: false, permanent: permanent || isOtp, category });

      const receptor = receptorOf(message.recipient);
      if (!receptor) return fail(true, "invalid_recipient");
      const planned = plan(message);
      if ("failure" in planned) return fail(true, planned.failure);

      const body = new URLSearchParams({ receptor, template: planned.template });
      planned.tokens.forEach((token, index) => body.set(index === 0 ? "token" : `token${index + 1}`, token));

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
      let status: number;
      let answer: unknown;
      try {
        // The URL carries the key; it is built here, used once, and never leaves this scope.
        const response = await doFetch(`${KAVENEGAR_HOST}/v1/${encodeURIComponent(apiKey)}/verify/lookup.json`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
          body,
          signal: controller.signal,
        });
        status = response.status;
        const raw = await response.text();
        try {
          answer = JSON.parse(raw);
        } catch {
          answer = null;
        }
      } catch (error) {
        // Network failure or timeout. The error is dropped: its message may carry the request URL.
        return fail(false, isAbort(error) || controller.signal.aborted ? "timeout" : "network_error");
      } finally {
        clearTimeout(timer);
      }

      const returned = (answer as { return?: { status?: unknown } } | null)?.return?.status;
      const code = typeof returned === "number" ? returned : undefined;
      if (status === 200 && code === 200) return { ok: true };

      // The code Kavenegar reports wins; without one, the HTTP status classifies the failure.
      const effective = code ?? status;
      if (effective === 200) return fail(false, "unreadable_response");
      const category = `kavenegar_${effective}`;
      if (PERMANENT_CODES.has(effective)) return fail(true, category);
      if (ACCOUNT_CODES.has(effective)) {
        // The owner can fix these (credentials, allowlist, plan); the line names the category only, so it reaches GlitchTip.
        log({ level: "error", event: "sms_provider_account_error", provider: "kavenegar", category });
      }
      return fail(false, category);
    },
  };
}

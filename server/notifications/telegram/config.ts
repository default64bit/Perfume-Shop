import {
  DEFAULT_TELEGRAM_API_BASE_URL,
  DEFAULT_TELEGRAM_POLL_TIMEOUT_SECONDS,
  DEFAULT_TELEGRAM_TIMEOUT_MS,
} from "../../../shared/constants/telegram";

// The Telegram bot's deployment configuration (.specs/telegram-bot/spec.md "Configuration"). The bot is optional
// everywhere: a missing or bad setup makes the channel not configured and is reported as a config error naming the
// key, never the value (the token and the proxy URL are secrets). Nothing here throws.

export type TelegramEnv = Record<string, string | undefined>;

export interface TelegramConfig {
  /** `operational` only with a token and a username, a valid proxy and API base, and no kill switch. */
  state: "operational" | "not_configured" | "disabled";
  token: string;
  username: string;
  apiBaseUrl: string;
  proxyUrl: string | null;
  timeoutMs: number;
  pollTimeoutSeconds: number;
  /** Each entry names a key and what is wrong; never a value. Empty when the setup is clean (or simply absent). */
  errors: string[];
}

const positiveInt = (raw: string | undefined, fallback: number): number | null => {
  if (!raw?.trim()) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
};

/** A proxy URL is `http://` or `https://` (CONNECT). SOCKS is refused with its own clear message. */
export function proxyUrlError(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return "NUXT_TELEGRAM_PROXY_URL is not a valid URL";
  }
  if (parsed.protocol.startsWith("socks")) return "NUXT_TELEGRAM_PROXY_URL uses SOCKS, which is not supported; use an http:// or https:// proxy";
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "NUXT_TELEGRAM_PROXY_URL must start with http:// or https://";
  return null;
}

export function resolveTelegramConfig(env: TelegramEnv = process.env): TelegramConfig {
  const token = (env.NUXT_TELEGRAM_BOT_TOKEN ?? "").trim();
  const username = (env.NUXT_TELEGRAM_BOT_USERNAME ?? "").replace(/^@/, "").trim();
  const apiBaseRaw = (env.NUXT_TELEGRAM_API_BASE_URL ?? "").trim().replace(/\/$/, "");
  const proxyRaw = (env.NUXT_TELEGRAM_PROXY_URL ?? "").trim();
  const errors: string[] = [];

  if (token && !username) errors.push("NUXT_TELEGRAM_BOT_USERNAME is required when NUXT_TELEGRAM_BOT_TOKEN is set");
  if (username && !token) errors.push("NUXT_TELEGRAM_BOT_TOKEN is required when NUXT_TELEGRAM_BOT_USERNAME is set");

  let apiBaseUrl = DEFAULT_TELEGRAM_API_BASE_URL;
  if (apiBaseRaw) {
    try {
      if (!/^https?:$/.test(new URL(apiBaseRaw).protocol)) throw new Error("scheme");
      apiBaseUrl = apiBaseRaw;
    } catch {
      errors.push("NUXT_TELEGRAM_API_BASE_URL must be an http(s) URL");
    }
  }

  let proxyUrl: string | null = null;
  if (proxyRaw) {
    const problem = proxyUrlError(proxyRaw);
    if (problem) errors.push(problem);
    else proxyUrl = proxyRaw;
  }

  const timeoutMs = positiveInt(env.NUXT_TELEGRAM_TIMEOUT_MS, DEFAULT_TELEGRAM_TIMEOUT_MS);
  if (timeoutMs === null) errors.push("NUXT_TELEGRAM_TIMEOUT_MS must be a positive whole number");
  const pollTimeoutSeconds = positiveInt(env.NUXT_TELEGRAM_POLL_TIMEOUT_SECONDS, DEFAULT_TELEGRAM_POLL_TIMEOUT_SECONDS);
  if (pollTimeoutSeconds === null) errors.push("NUXT_TELEGRAM_POLL_TIMEOUT_SECONDS must be a positive whole number");

  const killed = env.NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED?.trim().toLowerCase() === "false";
  const state = killed ? "disabled" : token && username && errors.length === 0 ? "operational" : "not_configured";
  return {
    state,
    token,
    username,
    apiBaseUrl,
    proxyUrl,
    timeoutMs: timeoutMs ?? DEFAULT_TELEGRAM_TIMEOUT_MS,
    pollTimeoutSeconds: pollTimeoutSeconds ?? DEFAULT_TELEGRAM_POLL_TIMEOUT_SECONDS,
    errors,
  };
}

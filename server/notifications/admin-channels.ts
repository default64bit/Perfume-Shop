import type { Executor } from "../database/types";
import type { Locale } from "../../shared/constants/database-enums";
import { CREDENTIAL_FAILURE, type AdminChannelKey } from "../../shared/constants/admin-channels";
import type { AttentionType } from "../../shared/constants/notification-catalog";
import { renderAttentionText } from "../../shared/utils/attention-message";
import { activeChatIdFor } from "../repositories/admin-telegram-bindings.repository";
import type { DeliveryResult } from "./providers";

// The one contract every external admin channel implements (.specs/notifications/spec.md "Admin notification
// channels"). The in-app inbox is not a channel: it is the base record every event writes. A later admin SMS or
// email channel is one adapter plus one registry entry; domain services and events never change.

/** What configuration alone says; the breaker's `degraded` is layered on top by `channelAvailability`. */
export type ConfiguredAvailability = "operational" | "not_configured" | "disabled";

export interface AdminChannelMessage {
  /** The address snapshot on the outbox row (for Telegram, the chat id). */
  address: string;
  text: string;
  eventKey: string;
}

export interface AdminNotificationChannel {
  readonly key: AdminChannelKey;
  /** Not configured (required config missing or bad) or disabled (the env kill switch); never throws. */
  availability(): ConfiguredAvailability;
  /** The admin's address on this channel, or null when they are unreachable (no active binding). */
  addressFor(db: Executor, adminUserId: string): Promise<string | null>;
  /** The message text for an attention event; at most the three non-personal tokens, plus the sign-in-gated link. */
  render(eventKey: AttentionType, tokens: readonly string[], locale: Locale, link: string | null): string;
  send(message: AdminChannelMessage): Promise<DeliveryResult>;
  /** The cheap request the worker repeats while the channel is degraded (Telegram `getMe`). */
  probe(): Promise<DeliveryResult>;
  /** Where an admin without a binding goes to connect, when the channel has such a place. */
  connectUrl?(): string | null;
}

export type AdminChannelRegistry = readonly AdminNotificationChannel[];

// ---- Telegram -------------------------------------------------------------------------------------------------

export interface TelegramChannelConfig {
  token?: string;
  username?: string;
  /** The kill switch `NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED`; only the literal `false` turns the channel off. */
  enabled?: string;
  apiBaseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

const DEFAULT_API_BASE = "https://api.telegram.org";

/** Maps a Bot API answer to a delivery result. Never keeps Telegram's description text: it can echo the chat or token. */
export function classifyTelegramResponse(status: number, body: unknown): DeliveryResult {
  if (status >= 200 && status < 300) return { ok: true };
  if (status === 401) return { ok: false, permanent: true, category: CREDENTIAL_FAILURE };
  if (status === 429) {
    const retry = Number((body as { parameters?: { retry_after?: unknown } } | null)?.parameters?.retry_after);
    return { ok: false, permanent: false, category: "rate_limited", ...(Number.isFinite(retry) && retry > 0 ? { retryAfterSeconds: Math.ceil(retry) } : {}) };
  }
  if (status === 403 || status === 400) return { ok: false, permanent: true, category: "recipient_rejected" };
  if (status >= 500) return { ok: false, permanent: false, category: "provider_unavailable" };
  return { ok: false, permanent: true, category: "unexpected_response" };
}

export function createTelegramChannel(config: TelegramChannelConfig): AdminNotificationChannel {
  const token = (config.token ?? "").trim();
  const username = (config.username ?? "").replace(/^@/, "").trim();
  const base = (config.apiBaseUrl ?? "").trim().replace(/\/$/, "") || DEFAULT_API_BASE;
  const doFetch = config.fetch ?? fetch;

  async function call(method: string, payload?: Record<string, unknown>): Promise<DeliveryResult> {
    try {
      const response = await doFetch(`${base}/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload ?? {}),
        signal: AbortSignal.timeout(config.timeoutMs ?? 10_000),
      });
      const body = await response.json().catch(() => null);
      return classifyTelegramResponse(response.status, body);
    } catch {
      // A network error or timeout: transient, and never persist its text (it can contain the token in the URL).
      return { ok: false, permanent: false, category: "network_error" };
    }
  }

  return {
    key: "telegram",
    availability: () => {
      if (config.enabled?.trim().toLowerCase() === "false") return "disabled";
      // A token without a username is a configuration error the spec treats as not configured.
      return token && username ? "operational" : "not_configured";
    },
    addressFor: async (db, adminUserId) => {
      const chatId = await activeChatIdFor(db, adminUserId);
      return chatId === null ? null : String(chatId);
    },
    render: (eventKey, tokens, locale, link) => {
      const text = renderAttentionText(eventKey, tokens, locale);
      return link ? `${text}\n${link}` : text;
    },
    send: (message) => call("sendMessage", { chat_id: message.address, text: message.text, disable_web_page_preview: true }),
    probe: () => call("getMe"),
    connectUrl: () => (username ? `https://t.me/${username}?start=connect` : null),
  };
}

// ---- Registry -------------------------------------------------------------------------------------------------

/** The v1 registry from deployment configuration. Read in the app and in the worker alike, so both agree. */
export function createAdminChannelRegistry(env: Record<string, string | undefined> = process.env): AdminChannelRegistry {
  return [
    createTelegramChannel({
      token: env.NUXT_TELEGRAM_BOT_TOKEN,
      username: env.NUXT_TELEGRAM_BOT_USERNAME,
      enabled: env.NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED,
      apiBaseUrl: env.NUXT_TELEGRAM_API_BASE_URL,
      timeoutMs: env.NUXT_TELEGRAM_TIMEOUT_MS ? Number(env.NUXT_TELEGRAM_TIMEOUT_MS) : undefined,
    }),
  ];
}

let current: AdminChannelRegistry | null = null;

export function getAdminChannels(): AdminChannelRegistry {
  return (current ??= createAdminChannelRegistry());
}

/** Replaces the registry (tests install a fake adapter); `null` goes back to the configured one. */
export function setAdminChannels(registry: AdminChannelRegistry | null): void {
  current = registry;
}

export const findChannel = (registry: AdminChannelRegistry, key: string) => registry.find((channel) => channel.key === key);

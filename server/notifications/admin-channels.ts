import type { Db, Executor } from "../database/types";
import type { Locale } from "../../shared/constants/database-enums";
import { CREDENTIAL_FAILURE, type AdminChannelKey } from "../../shared/constants/admin-channels";
import type { AttentionType } from "../../shared/constants/notification-catalog";
import { BOT_COPY } from "../../shared/constants/telegram-copy";
import { attentionTitle, renderAttentionText } from "../../shared/utils/attention-message";
import { activeChatIdFor } from "../repositories/admin-telegram-bindings.repository";
import { stopBindingForRejectedChat } from "../services/telegram-binding.service";
import type { DeliveryResult } from "./providers";
import { createBotApiClient, type BotApiClient } from "./telegram/client";
import { resolveTelegramConfig, type TelegramConfig, type TelegramEnv } from "./telegram/config";
import { createPacer, type Pacer } from "./telegram/pacer";
import { createPushChannel } from "./push/channel";
import { resolvePushConfig, type PushEnv } from "./push/config";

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
  locale: Locale;
  /** The absolute sign-in-gated link to the item, or null when the site has no public URL to give. */
  link: string | null;
  /** The inbox item the message is about; null for none. */
  notificationId: string | null;
}

/** What a channel may need beyond the message when it sends (push reads its device and counts unread). */
export interface AdminSendContext {
  db: Db;
}

/** A message about the subscription itself (rebound, invalidated): no attention item, no preferences. */
export interface AdminSystemMessage {
  address: string;
  eventKey: string;
  locale: Locale;
}

export interface AdminNotificationChannel {
  readonly key: AdminChannelKey;
  /** Not configured (required config missing or bad) or disabled (the env kill switch); never throws. */
  availability(): ConfiguredAvailability;
  /** The admin's addresses on this channel; empty when they are unreachable. Telegram: zero or one chat; push: one subscription id per device. */
  addressesFor(db: Executor, adminUserId: string): Promise<string[]>;
  /** The message text for an attention event; at most the three non-personal tokens, plus the sign-in-gated link. */
  render(eventKey: AttentionType, tokens: readonly string[], locale: Locale, link: string | null): string;
  send(message: AdminChannelMessage, context: AdminSendContext): Promise<DeliveryResult>;
  /** Sends one subscription system message; a channel without such messages leaves it out. */
  sendSystem?(message: AdminSystemMessage): Promise<DeliveryResult>;
  /** The recipient refused for good (a blocked bot, a missing chat): end the subscription at that address. */
  onRecipientRejected?(db: Db, address: string): Promise<void>;
  /** The cheap request the worker repeats while the channel is degraded (Telegram `getMe`). */
  probe(): Promise<DeliveryResult>;
  /** Where an admin without a binding goes to connect, when the channel has such a place. */
  connectUrl?(): string | null;
}

export type AdminChannelRegistry = readonly AdminNotificationChannel[];

// ---- Telegram -------------------------------------------------------------------------------------------------

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A link Telegram can show as a button: the site's own public origin. A localhost or IP-literal URL is rejected by Telegram. */
export function isPublicButtonUrl(link: string): boolean {
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    const host = url.hostname.toLowerCase();
    return !(host === "localhost" || host.endsWith(".localhost") || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith("["));
  } catch {
    return false;
  }
}

export interface TelegramChannelDeps {
  client?: BotApiClient;
  pacer?: Pacer;
}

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

export function createTelegramChannel(config: TelegramConfig, deps: TelegramChannelDeps = {}): AdminNotificationChannel {
  const client = deps.client ?? createBotApiClient({ token: config.token, apiBaseUrl: config.apiBaseUrl, proxyUrl: config.proxyUrl, timeoutMs: config.timeoutMs });
  const pacer = deps.pacer ?? createPacer();

  async function call(method: string, payload?: Record<string, unknown>): Promise<DeliveryResult> {
    const result = await client.call(method, payload);
    // A transport failure is transient, and its text is never kept (it can contain the token in the URL).
    if (result.kind === "network_error") return { ok: false, permanent: false, category: "network_error" };
    return classifyTelegramResponse(result.answer.status, result.answer.body);
  }

  async function sendMessage(chatId: string, payload: Record<string, unknown>): Promise<DeliveryResult> {
    await pacer.acquire(chatId);
    return call("sendMessage", { chat_id: chatId, link_preview_options: { is_disabled: true }, ...payload });
  }

  return {
    key: "telegram",
    availability: () => config.state,
    addressesFor: async (db, adminUserId) => {
      const chatId = await activeChatIdFor(db, adminUserId);
      return chatId === null ? [] : [String(chatId)];
    },
    // A bold title line and one detail line from the shared per-type copy; the link travels as a button, not as text.
    render: (eventKey, tokens, locale) => `<b>${escapeHtml(attentionTitle(eventKey, locale))}</b>\n${escapeHtml(renderAttentionText(eventKey, tokens, locale))}`,
    send: (message) =>
      sendMessage(message.address, {
        text: message.text,
        parse_mode: "HTML",
        ...(message.link && isPublicButtonUrl(message.link) ? { reply_markup: { inline_keyboard: [[{ text: BOT_COPY[message.locale].openInAdmin, url: message.link }]] } } : {}),
      }),
    sendSystem: (message) => sendMessage(message.address, { text: message.eventKey === "telegram.rebound" ? BOT_COPY[message.locale].rebound : BOT_COPY[message.locale].invalidated }),
    onRecipientRejected: (db, address) => stopBindingForRejectedChat(db, Number(address)),
    probe: () => call("getMe"),
    connectUrl: () => (config.username ? `https://t.me/${config.username}?start=connect` : null),
  };
}

// ---- Registry -------------------------------------------------------------------------------------------------

/** The v1 registry from deployment configuration. Read in the app and in the worker alike, so both agree. */
export function createAdminChannelRegistry(env: TelegramEnv & PushEnv = process.env): AdminChannelRegistry {
  return [createTelegramChannel(resolveTelegramConfig(env)), createPushChannel(resolvePushConfig(env))];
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

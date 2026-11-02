import { createHash } from "node:crypto";
import type { Db } from "../../database/types";
import { CONTACTS_PER_HOUR, UPDATES_PER_MINUTE } from "../../../shared/constants/telegram";
import { BOT_COPY, botLocaleFor } from "../../../shared/constants/telegram-copy";
import type { Locale } from "../../../shared/constants/database-enums";
import { localizedPath } from "../../../shared/utils/locale-path";
import { normalizeIranianMobile } from "../../../shared/utils/phone";
import { isConnected, stopFromChat, subscribeFromContact } from "../../services/telegram-binding.service";
import type { HealthLog } from "../channel-health";
import type { BotApiClient } from "./client";
import type { Pacer } from "./pacer";
import { createWindowLimiter } from "./rate-limit";

// The bot's brain (.specs/telegram-bot/spec.md "Commands and subscription", "Rate limits and privacy"): one update in,
// at most one reply out. Private chats only; a contact must be the sender's own; every refusal of a number is the same
// neutral sentence, and a refusal writes one log line (a hashed Telegram id and a category) and no audit row.

interface TelegramMessage {
  chat?: { id?: number; type?: string };
  from?: { id?: number; language_code?: string };
  text?: string;
  contact?: { phone_number?: string; user_id?: number };
}

export interface TelegramUpdate {
  update_id?: number;
  message?: TelegramMessage;
}

export interface BotDeps {
  db: Db;
  client: BotApiClient;
  /** Public site origin for the settings link in the success reply; without it the reply carries no link. */
  siteUrl?: string;
  username: string;
  log: HealthLog;
  pacer?: Pacer;
  now?: () => number;
  /** Salt for the hashed Telegram id in refusal logs. */
  hashSecret?: string;
}

export interface Bot {
  handleUpdate(update: TelegramUpdate): Promise<void>;
}

export function createBot(deps: BotDeps): Bot {
  const now = deps.now ?? Date.now;
  const updates = createWindowLimiter(UPDATES_PER_MINUTE, 60_000, now);
  const contacts = createWindowLimiter(CONTACTS_PER_HOUR, 3_600_000, now);
  const hashed = (telegramUserId: number) => createHash("sha256").update(`${deps.hashSecret ?? "telegram"}:${telegramUserId}`).digest("hex").slice(0, 16);

  async function reply(chatId: number, text: string, markup?: Record<string, unknown>) {
    await deps.pacer?.acquire(String(chatId));
    const result = await deps.client.call("sendMessage", { chat_id: chatId, text, ...(markup ? { reply_markup: markup } : {}) });
    // A failed reply is only logged, by status: Telegram's text can echo the chat.
    if (result.kind === "network_error" || result.answer.status >= 300) {
      deps.log({ level: "warn", event: "telegram_reply_failed", status: result.kind === "network_error" ? "network_error" : result.answer.status });
    }
  }

  const settingsLink = (locale: Locale) => (deps.siteUrl ? `\n${deps.siteUrl.replace(/\/$/, "")}${localizedPath("/admin/account/notifications", locale)}` : "");

  async function onContact(chatId: number, fromId: number, locale: Locale, contact: NonNullable<TelegramMessage["contact"]>) {
    const copy = BOT_COPY[locale];
    const refuse = async (category: string) => {
      deps.log({ level: "info", event: "telegram_subscribe_refused", telegramUser: hashed(fromId), category });
      await reply(chatId, copy.neutralRefusal, { remove_keyboard: true });
    };
    if (contacts.hit(fromId) !== "allowed") return reply(chatId, copy.tooMany);
    // `user_id` is optional in the Bot API; a missing one is not proof of an own contact.
    if (typeof contact.user_id !== "number" || contact.user_id !== fromId) return reply(chatId, copy.notOwnContact);
    const phone = normalizeIranianMobile(contact.phone_number);
    if (!phone) return refuse("phone_format");
    const result = await subscribeFromContact(deps.db, { telegramUserId: fromId, chatId, phoneE164: phone });
    if (result.kind === "refused") return refuse("not_active_admin");
    await reply(chatId, `${copy.subscribed}${settingsLink(locale)}`, { remove_keyboard: true });
  }

  async function onCommand(chatId: number, fromId: number, locale: Locale, command: string) {
    const copy = BOT_COPY[locale];
    switch (command) {
      case "start":
        return reply(chatId, copy.greeting, { keyboard: [[{ text: copy.sharePhone, request_contact: true }]], resize_keyboard: true, one_time_keyboard: true });
      case "stop":
        await stopFromChat(deps.db, fromId);
        return reply(chatId, copy.stopped, { remove_keyboard: true });
      case "status":
        return reply(chatId, (await isConnected(deps.db, fromId)) ? copy.connected : copy.notConnected);
      case "help":
        return reply(chatId, copy.help);
      default:
        return reply(chatId, copy.hint);
    }
  }

  /** `/start@ShopBot payload` is `start`; a command addressed to another bot is not ours. */
  function commandOf(text: string): string | null {
    const match = /^\/([a-z0-9_]+)(?:@(\w+))?(?:\s|$)/i.exec(text.trim());
    if (!match) return null;
    if (match[2] && match[2].toLowerCase() !== deps.username.toLowerCase()) return null;
    return match[1]!.toLowerCase();
  }

  return {
    async handleUpdate(update) {
      const message = update.message;
      const chatId = message?.chat?.id;
      const fromId = message?.from?.id;
      // Group chats and every other update type are ignored.
      if (!message || message.chat?.type !== "private" || typeof chatId !== "number" || typeof fromId !== "number") return;
      const locale = botLocaleFor(message.from?.language_code);
      const limit = updates.hit(chatId);
      if (limit !== "allowed") return limit === "limited_first" ? reply(chatId, BOT_COPY[locale].tooMany) : undefined;
      if (message.contact) return onContact(chatId, fromId, locale, message.contact);
      const command = typeof message.text === "string" ? commandOf(message.text) : null;
      return onCommand(chatId, fromId, locale, command ?? "");
    },
  };
}

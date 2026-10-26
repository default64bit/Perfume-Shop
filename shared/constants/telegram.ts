// Limits and identifiers of the admin Telegram bot (.specs/telegram-bot/spec.md). Drafts of the copy live in
// `telegram-copy.ts`; the numbers here are the spec's.

/** Contact submissions one Telegram user may make per hour. */
export const CONTACTS_PER_HOUR = 5;
/** Updates the bot handles per chat per minute. */
export const UPDATES_PER_MINUTE = 20;
/** The sender's pacing: one message per second per chat, twenty per second overall. */
export const MESSAGES_PER_CHAT_INTERVAL_MS = 1_000;
export const MESSAGES_PER_SECOND_OVERALL = 20;

export const DEFAULT_TELEGRAM_API_BASE_URL = "https://api.telegram.org";
export const DEFAULT_TELEGRAM_TIMEOUT_MS = 10_000;
export const DEFAULT_TELEGRAM_POLL_TIMEOUT_SECONDS = 30;

/** `ended_reason` values this bot writes; the hooks of disable, demote and phone change write their own. */
export const BINDING_END_REASONS = { rebound: "rebound", userStop: "user_stop", blocked: "blocked_by_user" } as const;

/** The outbox event keys of the two system messages (rows without a `recipient_user_id`). */
export const TELEGRAM_SYSTEM_EVENTS = ["telegram.rebound", "telegram.invalidated"] as const;
export type TelegramSystemEvent = (typeof TELEGRAM_SYSTEM_EVENTS)[number];
export const isTelegramSystemEvent = (key: string): key is TelegramSystemEvent => (TELEGRAM_SYSTEM_EVENTS as readonly string[]).includes(key);

/** Two-int advisory lock namespace for the one polling consumer per bot token. */
export const TELEGRAM_POLL_LOCK_NAMESPACE = 0x74670001;

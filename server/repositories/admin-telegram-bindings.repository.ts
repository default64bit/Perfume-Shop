import { and, eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { adminNotificationSettings, adminTelegramBindings, notificationOutbox } from "../database/schema";
import type { Locale } from "../../shared/constants/database-enums";

/**
 * Ends the admin's active Telegram binding as `invalidated` (the subscription stays off until the
 * admin verifies ownership again). Returns the binding id, or null when there was no active binding.
 */
export async function invalidateActiveForAdmin(db: Executor, adminUserId: string, reason: string, at: Date): Promise<string | null> {
  const [row] = await db
    .update(adminTelegramBindings)
    .set({ status: "invalidated", endedAt: at, endedReason: reason })
    .where(and(eq(adminTelegramBindings.adminUserId, adminUserId), eq(adminTelegramBindings.status, "active")))
    .returning({ id: adminTelegramBindings.id, chatId: adminTelegramBindings.chatId });
  if (!row) return null;
  // The chat is told, best effort, in the admin's message language, through the outbox in the same transaction.
  const [settings] = await db.select({ locale: adminNotificationSettings.messageLocale }).from(adminNotificationSettings).where(eq(adminNotificationSettings.adminUserId, adminUserId)).limit(1);
  await insertSystemMessage(db, { dedupeKey: `telegram-system:invalidated:${row.id}`, eventKey: "telegram.invalidated", locale: settings?.locale ?? "fa", chatId: row.chatId, sourceEntityId: row.id });
  return row.id;
}

/** The chat id of the admin's active binding, or null when they have none. */
export async function activeChatIdFor(db: Executor, adminUserId: string): Promise<number | null> {
  const [row] = await db
    .select({ chatId: adminTelegramBindings.chatId })
    .from(adminTelegramBindings)
    .where(and(eq(adminTelegramBindings.adminUserId, adminUserId), eq(adminTelegramBindings.status, "active")))
    .limit(1);
  return row?.chatId ?? null;
}

// ---- The bot's subscription lifecycle (.specs/telegram-bot/spec.md) -------------------------------------------

export interface BindingRow {
  id: string;
  adminUserId: string;
  telegramUserId: number;
  chatId: number;
  phoneE164: string;
}

const bindingColumns = {
  id: adminTelegramBindings.id,
  adminUserId: adminTelegramBindings.adminUserId,
  telegramUserId: adminTelegramBindings.telegramUserId,
  chatId: adminTelegramBindings.chatId,
  phoneE164: adminTelegramBindings.phoneE164,
};

/** The active binding of a Telegram identity, whichever admin holds it. */
export async function activeByTelegramUser(db: Executor, telegramUserId: number): Promise<BindingRow | null> {
  const [row] = await db
    .select(bindingColumns)
    .from(adminTelegramBindings)
    .where(and(eq(adminTelegramBindings.telegramUserId, telegramUserId), eq(adminTelegramBindings.status, "active")))
    .limit(1);
  return row ?? null;
}

/** The active binding of a chat, used when Telegram refuses to deliver there. */
export async function activeByChat(db: Executor, chatId: number): Promise<BindingRow | null> {
  const [row] = await db.select(bindingColumns).from(adminTelegramBindings).where(and(eq(adminTelegramBindings.chatId, chatId), eq(adminTelegramBindings.status, "active"))).limit(1);
  return row ?? null;
}

export async function activeByAdmin(db: Executor, adminUserId: string): Promise<BindingRow | null> {
  const [row] = await db
    .select(bindingColumns)
    .from(adminTelegramBindings)
    .where(and(eq(adminTelegramBindings.adminUserId, adminUserId), eq(adminTelegramBindings.status, "active")))
    .limit(1);
  return row ?? null;
}

/** Ends one binding; true only for the call that ended it. */
export async function endBinding(db: Executor, id: string, status: "stopped" | "invalidated", reason: string, at: Date): Promise<boolean> {
  const ended = await db
    .update(adminTelegramBindings)
    .set({ status, endedAt: at, endedReason: reason })
    .where(and(eq(adminTelegramBindings.id, id), eq(adminTelegramBindings.status, "active")))
    .returning({ id: adminTelegramBindings.id });
  return ended.length > 0;
}

export async function insertBinding(db: Executor, row: { adminUserId: string; telegramUserId: number; chatId: number; phoneE164: string }): Promise<string> {
  const [inserted] = await db.insert(adminTelegramBindings).values(row).returning({ id: adminTelegramBindings.id });
  return inserted!.id;
}

/** The active, enabled account holding at least one role whose verified phone is `phoneE164`; null for anyone else. */
export async function findActiveAdminByPhone(db: Executor, phoneE164: string): Promise<{ id: string } | null> {
  const result = await db.execute(sql`
    SELECT u.id FROM users u
    WHERE u.phone_e164 = ${phoneE164} AND u.status = 'active' AND u.phone_verified_at IS NOT NULL
      AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id)
    LIMIT 1`);
  const row = result.rows[0] as { id: string } | undefined;
  return row ? { id: row.id } : null;
}

export interface SystemMessageRow {
  dedupeKey: string;
  eventKey: string;
  locale: Locale;
  chatId: number;
  sourceEntityId: string;
}

/** Queues one subscription system message: a Telegram row with no `recipient_user_id`, so no preference or permission applies. */
export async function insertSystemMessage(db: Executor, row: SystemMessageRow): Promise<void> {
  await db
    .insert(notificationOutbox)
    .values({
      dedupeKey: row.dedupeKey,
      channel: "telegram",
      eventKey: row.eventKey,
      locale: row.locale,
      recipient: String(row.chatId),
      tokens: [],
      sourceEntityType: "admin_telegram_binding",
      sourceEntityId: row.sourceEntityId,
    })
    .onConflictDoNothing({ target: notificationOutbox.dedupeKey });
}

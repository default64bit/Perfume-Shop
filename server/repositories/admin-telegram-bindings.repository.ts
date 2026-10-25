import { and, eq } from "drizzle-orm";
import type { Executor } from "../database/types";
import { adminTelegramBindings } from "../database/schema";

/**
 * Ends the admin's active Telegram binding as `invalidated` (the subscription stays off until the
 * admin verifies ownership again). Returns the binding id, or null when there was no active binding.
 */
export async function invalidateActiveForAdmin(db: Executor, adminUserId: string, reason: string, at: Date): Promise<string | null> {
  const [row] = await db
    .update(adminTelegramBindings)
    .set({ status: "invalidated", endedAt: at, endedReason: reason })
    .where(and(eq(adminTelegramBindings.adminUserId, adminUserId), eq(adminTelegramBindings.status, "active")))
    .returning({ id: adminTelegramBindings.id });
  return row?.id ?? null;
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

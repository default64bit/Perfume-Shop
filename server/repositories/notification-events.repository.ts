import { and, eq, isNull, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { notificationOutbox, notifications } from "../database/schema";
import type { Locale } from "../../shared/constants/database-enums";

export interface NewAttention {
  type: string;
  requiredPermission: string;
  sourceEntityType: string;
  sourceEntityId: string;
  tokens: string[];
  dedupeKey: string;
}

/** Inserts the notification unless one with the same dedupe key exists; returns its id only when it was inserted. */
export async function insertAttention(tx: Executor, row: NewAttention): Promise<string | undefined> {
  const [inserted] = await tx.insert(notifications).values(row).onConflictDoNothing({ target: notifications.dedupeKey }).returning({ id: notifications.id });
  return inserted?.id;
}

export interface NewSmsOutboxRow {
  dedupeKey: string;
  eventKey: string;
  locale: Locale;
  recipient: string;
  tokens: string[];
  sourceEntityType: string;
  sourceEntityId: string;
}

/** Queues one customer SMS unless one with the same dedupe key exists; returns its id only when it was queued. */
export async function insertSmsOutbox(tx: Executor, row: NewSmsOutboxRow): Promise<string | undefined> {
  const [inserted] = await tx
    .insert(notificationOutbox)
    .values({ ...row, channel: "sms" })
    .onConflictDoNothing({ target: notificationOutbox.dedupeKey })
    .returning({ id: notificationOutbox.id });
  return inserted?.id;
}

/** Sets `resolved_at` on an unresolved notification; true only for the call that resolved it. */
export async function markResolved(tx: Executor, dedupeKey: string): Promise<boolean> {
  const resolved = await tx
    .update(notifications)
    .set({ resolvedAt: sql`now()` })
    .where(and(eq(notifications.dedupeKey, dedupeKey), isNull(notifications.resolvedAt)))
    .returning({ id: notifications.id });
  return resolved.length > 0;
}

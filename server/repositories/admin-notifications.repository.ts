import { and, count, desc, eq, inArray, isNull, lte, notExists, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { adminNotificationReads, notifications } from "../database/schema";
import { ATTENTION_TYPES, type AttentionType } from "../../shared/constants/notification-catalog";
import type { InboxTab } from "../../shared/schemas/admin-notifications";

// The admin inbox (admin-notifications spec). Visibility is evaluated at read time from the admin's current
// permissions, so gaining a permission shows the type's older items and losing it hides them. Read state is
// one row per (notification, admin); a missing row is unread.

const KNOWN_TYPES = Object.keys(ATTENTION_TYPES);

const visibleTo = (permissions: readonly string[]): SQL | undefined =>
  permissions.length === 0 ? sql`false` : and(inArray(notifications.requiredPermission, [...permissions]), inArray(notifications.type, KNOWN_TYPES));

const unreadBy = (adminUserId: string): SQL =>
  notExists(
    sql`(select 1 from ${adminNotificationReads} where ${adminNotificationReads.notificationId} = ${notifications.id} and ${adminNotificationReads.adminUserId} = ${adminUserId})`,
  );

const readBy = (adminUserId: string): SQL =>
  sql`exists (select 1 from ${adminNotificationReads} where ${adminNotificationReads.notificationId} = ${notifications.id} and ${adminNotificationReads.adminUserId} = ${adminUserId})`;

export interface InboxRow {
  id: string;
  type: AttentionType;
  tokens: string[];
  sourceEntityType: string;
  sourceEntityId: string;
  createdAt: Date;
  resolvedAt: Date | null;
  read: boolean;
}

const tabFilter = (tab: InboxTab, adminUserId: string): SQL | undefined =>
  tab === "unread" ? and(isNull(notifications.resolvedAt), unreadBy(adminUserId)) : tab === "open" ? isNull(notifications.resolvedAt) : tab === "read" ? readBy(adminUserId) : undefined;

/** The bell's count: unresolved ∧ unread ∧ permitted. */
export async function countUnread(db: Executor, adminUserId: string, permissions: readonly string[]): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(visibleTo(permissions), isNull(notifications.resolvedAt), unreadBy(adminUserId)));
  return row?.n ?? 0;
}

export async function listInbox(
  db: Executor,
  query: { adminUserId: string; permissions: readonly string[]; tab: InboxTab; type?: AttentionType; limit: number; offset: number },
): Promise<{ rows: InboxRow[]; total: number }> {
  const where = and(visibleTo(query.permissions), tabFilter(query.tab, query.adminUserId), query.type ? eq(notifications.type, query.type) : undefined);
  const [totalRow] = await db.select({ n: count() }).from(notifications).where(where);
  const rows = await db
    .select({
      id: notifications.id,
      type: notifications.type,
      tokens: notifications.tokens,
      sourceEntityType: notifications.sourceEntityType,
      sourceEntityId: notifications.sourceEntityId,
      createdAt: notifications.createdAt,
      resolvedAt: notifications.resolvedAt,
      read: sql<boolean>`${readBy(query.adminUserId)}`,
    })
    .from(notifications)
    .where(where)
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(query.limit)
    .offset(query.offset);
  return { rows: rows.map((row) => ({ ...row, type: row.type as AttentionType, tokens: row.tokens ?? [] })), total: totalRow?.n ?? 0 };
}

/** Whether the admin may see this notification right now (it exists, has a known type, and they hold its permission). */
export async function isVisible(db: Executor, id: string, permissions: readonly string[]): Promise<boolean> {
  const [row] = await db.select({ id: notifications.id }).from(notifications).where(and(eq(notifications.id, id), visibleTo(permissions))).limit(1);
  return row !== undefined;
}

export async function markRead(db: Executor, id: string, adminUserId: string): Promise<void> {
  await db.insert(adminNotificationReads).values({ notificationId: id, adminUserId }).onConflictDoNothing();
}

export async function markUnread(db: Executor, id: string, adminUserId: string): Promise<void> {
  await db.delete(adminNotificationReads).where(and(eq(adminNotificationReads.notificationId, id), eq(adminNotificationReads.adminUserId, adminUserId)));
}

/** Marks every unresolved, visible, unread item created up to `before`; later items stay unread. Returns how many it marked. */
export async function markAllRead(db: Executor, adminUserId: string, permissions: readonly string[], before: Date): Promise<number> {
  const pending = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(visibleTo(permissions), isNull(notifications.resolvedAt), unreadBy(adminUserId), lte(notifications.createdAt, before)));
  if (pending.length === 0) return 0;
  const inserted = await db
    .insert(adminNotificationReads)
    .values(pending.map((row) => ({ notificationId: row.id, adminUserId })))
    .onConflictDoNothing()
    .returning({ id: adminNotificationReads.notificationId });
  return inserted.length;
}

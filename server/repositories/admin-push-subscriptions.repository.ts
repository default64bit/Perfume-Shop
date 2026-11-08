import { and, asc, eq, lt, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { adminPushSubscriptions } from "../database/schema";
import type { Locale } from "../../shared/constants/database-enums";

// SQL for the `push` admin channel's devices (notifications spec "Browser push channel for admins"). The endpoint and
// the keys are capability material: only `findSendTarget` returns them, and only for the send itself. A slice that
// adds the subscribe/remove API, the settings device list or the lifecycle hooks reuses these functions.

export interface PushSubscriptionInput {
  adminUserId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  localeScope: Locale;
  deviceLabel: string;
}

export interface PushDevice {
  id: string;
  adminUserId: string;
  localeScope: Locale;
  deviceLabel: string;
  createdAt: Date;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
}

export interface PushSendTarget {
  id: string;
  adminUserId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

const deviceColumns = {
  id: adminPushSubscriptions.id,
  adminUserId: adminPushSubscriptions.adminUserId,
  localeScope: adminPushSubscriptions.localeScope,
  deviceLabel: adminPushSubscriptions.deviceLabel,
  createdAt: adminPushSubscriptions.createdAt,
  lastSuccessAt: adminPushSubscriptions.lastSuccessAt,
  lastFailureAt: adminPushSubscriptions.lastFailureAt,
};

/** The admin's push addresses: one subscription id per device, oldest first. */
export async function subscriptionIdsFor(db: Executor, adminUserId: string): Promise<string[]> {
  const rows = await db.select({ id: adminPushSubscriptions.id }).from(adminPushSubscriptions).where(eq(adminPushSubscriptions.adminUserId, adminUserId)).orderBy(asc(adminPushSubscriptions.createdAt), asc(adminPushSubscriptions.id));
  return rows.map((row) => row.id);
}

/** The admin's devices without their endpoint or keys (the settings device list). */
export async function listDevices(db: Executor, adminUserId: string): Promise<PushDevice[]> {
  return db.select(deviceColumns).from(adminPushSubscriptions).where(eq(adminPushSubscriptions.adminUserId, adminUserId)).orderBy(asc(adminPushSubscriptions.createdAt), asc(adminPushSubscriptions.id));
}

/** Creates the device, or moves an endpoint that belongs to another admin to this one (keys and label refresh). */
export async function upsertSubscription(db: Executor, input: PushSubscriptionInput): Promise<PushDevice> {
  const [row] = await db
    .insert(adminPushSubscriptions)
    .values(input)
    .onConflictDoUpdate({
      target: adminPushSubscriptions.endpoint,
      set: { adminUserId: input.adminUserId, p256dh: input.p256dh, auth: input.auth, localeScope: input.localeScope, deviceLabel: input.deviceLabel },
    })
    .returning(deviceColumns);
  return row!;
}

/** What a send needs, read at send time so the endpoint never rests anywhere else. */
export async function findSendTarget(db: Executor, id: string): Promise<PushSendTarget | null> {
  const [row] = await db
    .select({ id: adminPushSubscriptions.id, adminUserId: adminPushSubscriptions.adminUserId, endpoint: adminPushSubscriptions.endpoint, p256dh: adminPushSubscriptions.p256dh, auth: adminPushSubscriptions.auth })
    .from(adminPushSubscriptions)
    .where(eq(adminPushSubscriptions.id, id))
    .limit(1);
  return row ?? null;
}

/** Deletes one device and returns what its audit event may say (never the endpoint or keys); null when it is already gone. */
export async function deleteSubscription(db: Executor, id: string): Promise<PushDevice | null> {
  const [row] = await db.delete(adminPushSubscriptions).where(eq(adminPushSubscriptions.id, id)).returning(deviceColumns);
  return row ?? null;
}

export async function markSuccess(db: Executor, id: string): Promise<void> {
  await db.update(adminPushSubscriptions).set({ lastSuccessAt: sql`now()` }).where(eq(adminPushSubscriptions.id, id));
}

export async function markFailure(db: Executor, id: string): Promise<void> {
  await db.update(adminPushSubscriptions).set({ lastFailureAt: sql`now()` }).where(eq(adminPushSubscriptions.id, id));
}

/** The endpoint's current owner, or null: lets a subscribe say it moved a device from another admin (the owner id is audit-safe, the endpoint is not). */
export async function ownerOfEndpoint(db: Executor, endpoint: string): Promise<string | null> {
  const [row] = await db.select({ adminUserId: adminPushSubscriptions.adminUserId }).from(adminPushSubscriptions).where(eq(adminPushSubscriptions.endpoint, endpoint)).limit(1);
  return row?.adminUserId ?? null;
}

/** Deletes the admin's own device by id; null when it is gone or belongs to someone else. */
export async function deleteOwnedById(db: Executor, adminUserId: string, id: string): Promise<PushDevice | null> {
  const [row] = await db.delete(adminPushSubscriptions).where(and(eq(adminPushSubscriptions.id, id), eq(adminPushSubscriptions.adminUserId, adminUserId))).returning(deviceColumns);
  return row ?? null;
}

/** Deletes the admin's own device by endpoint ("this browser"); null when it is gone or belongs to someone else. */
export async function deleteOwnedByEndpoint(db: Executor, adminUserId: string, endpoint: string): Promise<PushDevice | null> {
  const [row] = await db.delete(adminPushSubscriptions).where(and(eq(adminPushSubscriptions.endpoint, endpoint), eq(adminPushSubscriptions.adminUserId, adminUserId))).returning(deviceColumns);
  return row ?? null;
}

/** Deletes every device of an admin (disable and demote) and returns them, so each can be audited. */
export async function deleteAllForAdmin(db: Executor, adminUserId: string): Promise<PushDevice[]> {
  return db.delete(adminPushSubscriptions).where(eq(adminPushSubscriptions.adminUserId, adminUserId)).returning(deviceColumns);
}

/** Deletes the devices with no success since `cutoff` (from `created_at` when they never had one); returns how many. */
export async function deleteStale(db: Executor, cutoff: Date): Promise<number> {
  const rows = await db
    .delete(adminPushSubscriptions)
    .where(lt(sql`coalesce(${adminPushSubscriptions.lastSuccessAt}, ${adminPushSubscriptions.createdAt})`, cutoff))
    .returning({ id: adminPushSubscriptions.id });
  return rows.length;
}

import { and, count, desc, eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { addresses } from "../database/schema";

const columns = {
  id: addresses.id,
  label: addresses.label,
  province: addresses.province,
  city: addresses.city,
  postalCode: addresses.postalCode,
  addressText: addresses.addressText,
  recipientPhone: addresses.recipientPhone,
  isDefault: addresses.isDefault,
  createdAt: addresses.createdAt,
};
export interface AddressRow {
  id: string;
  label: string | null;
  province: string;
  city: string;
  postalCode: string;
  addressText: string;
  recipientPhone: string;
  isDefault: boolean;
  createdAt: Date;
}

export interface NewAddress {
  label: string | null;
  province: string;
  city: string;
  postalCode: string;
  addressText: string;
  recipientPhone: string;
}

/** Serializes every change to one user's addresses for the rest of the transaction (the cap, the default swap). */
export async function lockUserAddresses(db: Executor, userId: string) {
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`addresses:${userId}`}, 0))`);
}

/** The user's addresses: the default first, then newest first (id breaks ties). */
export async function listForUser(db: Executor, userId: string): Promise<AddressRow[]> {
  return await db
    .select(columns)
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(desc(addresses.isDefault), desc(addresses.createdAt), desc(addresses.id));
}

export async function countForUser(db: Executor, userId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(addresses).where(eq(addresses.userId, userId));
  return row?.n ?? 0;
}

/** One address, only when it belongs to the user: another user's id reads as absent. */
export async function findOwned(db: Executor, userId: string, id: string): Promise<AddressRow | null> {
  const [row] = await db
    .select(columns)
    .from(addresses)
    .where(and(eq(addresses.id, id), eq(addresses.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function insert(db: Executor, userId: string, values: NewAddress & { isDefault: boolean }): Promise<AddressRow> {
  const [row] = await db.insert(addresses).values({ userId, ...values }).returning(columns);
  return row!;
}

export async function update(db: Executor, userId: string, id: string, values: Partial<NewAddress>): Promise<AddressRow | null> {
  const [row] = await db
    .update(addresses)
    .set(values)
    .where(and(eq(addresses.id, id), eq(addresses.userId, userId)))
    .returning(columns);
  return row ?? null;
}

/** Clears the user's default (first: the unique index allows one default per user). */
export async function clearDefault(db: Executor, userId: string) {
  await db
    .update(addresses)
    .set({ isDefault: false })
    .where(and(eq(addresses.userId, userId), eq(addresses.isDefault, true)));
}

export async function setDefault(db: Executor, userId: string, id: string): Promise<AddressRow | null> {
  const [row] = await db
    .update(addresses)
    .set({ isDefault: true })
    .where(and(eq(addresses.id, id), eq(addresses.userId, userId)))
    .returning(columns);
  return row ?? null;
}

/** Deletes the row. Orders hold their own snapshot, so nothing references it. */
export async function remove(db: Executor, userId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(addresses)
    .where(and(eq(addresses.id, id), eq(addresses.userId, userId)))
    .returning({ id: addresses.id });
  return rows.length > 0;
}

import { and, eq, isNull } from "drizzle-orm";
import type { Executor } from "../database/types";
import { users } from "../database/schema";

export async function findStatusByPhone(db: Executor, phoneE164: string) {
  const [row] = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.phoneE164, phoneE164))
    .limit(1);
  return row?.status ?? null;
}

export async function findByPhone(db: Executor, phoneE164: string) {
  const [row] = await db
    .select({ id: users.id, status: users.status, phoneVerifiedAt: users.phoneVerifiedAt })
    .from(users)
    .where(eq(users.phoneE164, phoneE164))
    .limit(1);
  return row ?? null;
}

/** Registers a normal user: never an admin, no names. Roles are only ever granted by an admin workflow. */
export async function insertVerified(db: Executor, phoneE164: string, verifiedAt: Date) {
  const [row] = await db
    .insert(users)
    .values({ phoneE164, phoneVerifiedAt: verifiedAt })
    .returning({ id: users.id });
  return row!;
}

export async function markPhoneVerified(db: Executor, id: string, verifiedAt: Date) {
  await db.update(users).set({ phoneVerifiedAt: verifiedAt }).where(eq(users.id, id));
}

export async function findAccessById(db: Executor, id: string) {
  const [row] = await db
    .select({ status: users.status, isDefaultAdmin: users.isDefaultAdmin })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return row ?? null;
}

export async function setStatus(db: Executor, id: string, status: "active" | "disabled") {
  await db.update(users).set({ status }).where(eq(users.id, id));
}

export async function findPhoneById(db: Executor, id: string) {
  const [row] = await db
    .select({ phoneE164: users.phoneE164, status: users.status })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return row ?? null;
}

/** Replaces the sign-in phone. The unique index on `phone_e164` settles a race with another account. */
export async function changePhone(db: Executor, id: string, phoneE164: string, verifiedAt: Date) {
  await db.update(users).set({ phoneE164, phoneVerifiedAt: verifiedAt }).where(eq(users.id, id));
}

export async function findAccountById(db: Executor, id: string) {
  const [row] = await db
    .select({ givenName: users.givenName, familyName: users.familyName, phoneE164: users.phoneE164 })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return row ?? null;
}

/** Sets both names and returns the account, or null when the user does not exist. */
export async function updateNames(db: Executor, id: string, names: { givenName: string; familyName: string }) {
  const [row] = await db
    .update(users)
    .set(names)
    .where(eq(users.id, id))
    .returning({ givenName: users.givenName, familyName: users.familyName, phoneE164: users.phoneE164 });
  return row ?? null;
}

/** Saves the names to an account that has none yet; an account that already has names is left alone. */
export async function fillNamesIfMissing(db: Executor, id: string, names: { givenName: string; familyName: string }) {
  await db
    .update(users)
    .set(names)
    .where(and(eq(users.id, id), isNull(users.givenName), isNull(users.familyName)));
}

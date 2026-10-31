import { asc, sql } from "drizzle-orm";
import { bottleSizes } from "../database/schema";
import type { Executor, Tx } from "../database/types";

export type ImportTable = "brands" | "scent_notes" | "occasions";

/**
 * Takes the admin's import lock for the rest of the transaction, or says someone holds it: a Postgres advisory
 * transaction lock, so the guard holds across processes and is released by commit, rollback or a dropped connection.
 */
export async function tryLockImport(tx: Tx, userId: string): Promise<boolean> {
  const result = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${`catalog-import:${userId}`}, 0)) AS locked`);
  return (result.rows[0] as { locked: boolean }).locked;
}

/**
 * The records of a table whose English name matches one of `names` by the database's own identity
 * (`lower(btrim(name_en))`, the unique index), with the name each match was found by.
 */
export async function findByEnglishNames(db: Executor, table: ImportTable, names: string[]): Promise<{ id: string; input: string; nameEn: string; nameFa: string | null }[]> {
  if (names.length === 0) return [];
  const result = await db.execute(
    sql`SELECT t.id, i.name AS input, t.name_en AS "nameEn", t.name_fa AS "nameFa"
        FROM jsonb_array_elements_text(${JSON.stringify(names)}::jsonb) AS i(name)
        JOIN ${sql.raw(table)} t ON lower(btrim(t.name_en)) = lower(btrim(i.name))`,
  );
  return result.rows as { id: string; input: string; nameEn: string; nameFa: string | null }[];
}

/** Every bottle size with whether it is enabled at this moment: prices are checked against it. */
export async function listBottleSizes(db: Executor): Promise<{ id: string; sizeMl: number; enabled: boolean }[]> {
  return db.select({ id: bottleSizes.id, sizeMl: bottleSizes.sizeMl, enabled: bottleSizes.enabled }).from(bottleSizes).orderBy(asc(bottleSizes.sizeMl));
}

import { eq, sql } from "drizzle-orm";
import type { Db } from "../database/types";
import { bottleSizes, brands, occasions, scentNotes } from "../database/schema";
import { PREREQUISITES, type PrerequisiteKey, type PrerequisiteRecord, type PrerequisiteStatus } from "../../shared/constants/admin-prerequisites";

/** Whether at least one row of each prerequisite kind exists (counts only; nothing about the records leaves the server). */
async function met(db: Db): Promise<Record<PrerequisiteKey, boolean>> {
  const any = async (table: typeof brands | typeof scentNotes | typeof occasions) => (await db.select({ one: sql<number>`1` }).from(table).limit(1)).length > 0;
  const [brand, note, occasion, size] = await Promise.all([
    any(brands),
    any(scentNotes),
    any(occasions),
    db.select({ one: sql<number>`1` }).from(bottleSizes).where(eq(bottleSizes.enabled, true)).limit(1).then((rows) => rows.length > 0),
  ]);
  return { brand, "scent-note": note, occasion, "bottle-size": size };
}

/** The status of a record's setup checklist (admin-setup-checklist spec): a met flag per declared prerequisite. */
export async function getPrerequisiteStatus({ db }: { db: Db }, record: PrerequisiteRecord): Promise<PrerequisiteStatus> {
  const flags = await met(db);
  return { record, items: PREREQUISITES[record].items.map((item) => ({ key: item.key, met: flags[item.key] })) };
}

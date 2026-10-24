import { eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { shopSettings, users } from "../database/schema";

export interface SettingValues {
  deliveryFeeToman: number | null;
  freeDeliveryThresholdToman: number | null;
  giftWrapFeeToman: number | null;
  trackingUrlPrefix: string | null;
}

export interface SettingsRecord extends SettingValues {
  revision: number;
  updatedAt: Date;
  updatedByName: string | null;
}

const columns = {
  deliveryFeeToman: shopSettings.deliveryFeeToman,
  freeDeliveryThresholdToman: shopSettings.freeDeliveryThresholdToman,
  giftWrapFeeToman: shopSettings.giftWrapFeeToman,
  trackingUrlPrefix: shopSettings.trackingUrlPrefix,
  revision: shopSettings.revision,
  updatedAt: shopSettings.updatedAt,
  updatedByName: sql<string | null>`coalesce(nullif(btrim(concat_ws(' ', ${users.givenName}, ${users.familyName})), ''), ${users.phoneE164})`,
};

function selectSettings(db: Executor) {
  return db.select(columns).from(shopSettings).leftJoin(users, eq(users.id, shopSettings.updatedBy)).where(eq(shopSettings.id, 1));
}

/** The singleton settings row (created by migration) with the last editor's name. */
export async function readSettings(db: Executor): Promise<SettingsRecord> {
  const [row] = await selectSettings(db).limit(1);
  return row!;
}

/** Locks the settings row for the rest of the transaction, so two saves are serialised. */
export async function lockSettings(tx: Executor): Promise<SettingsRecord> {
  const [row] = await selectSettings(tx).for("update", { of: shopSettings }).limit(1);
  return row!;
}

/** Writes the changed values, the editor and a new version; `revision` only moves when the caller says an amount changed. */
export async function applySettings(tx: Executor, changes: Partial<SettingValues>, revision: number, editorId: string): Promise<void> {
  await tx
    .update(shopSettings)
    .set({ ...changes, revision, updatedBy: editorId, updatedAt: sql`clock_timestamp()` })
    .where(eq(shopSettings.id, 1));
}

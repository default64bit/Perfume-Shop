import type { Db, Tx } from "../database/types";
import type { AdminShopSettings, CheckoutStatus, DeliverySaveBody, GiftWrapSaveBody, TrackingSaveBody } from "../../shared/schemas/admin-shop-settings";
import { deliveryConfigured } from "../../shared/utils/shop-settings";
import * as repository from "../repositories/admin-shop-settings.repository";
import type { SettingValues, SettingsRecord } from "../repositories/admin-shop-settings.repository";
import { staleSettings } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

// The four checkout settings (admin-shop-settings spec). Each card saves through `saveFields`: lock the
// row, check the version the admin loaded, write only what changed, and audit it. A save that changes
// nothing writes and audits nothing; `revision` (which invalidates unconsumed checkout quotes) moves only
// when an amount changes.

export interface ShopSettingsDeps {
  db: Db;
}

const AMOUNT_KEYS = ["deliveryFeeToman", "freeDeliveryThresholdToman", "giftWrapFeeToman"] as const satisfies readonly (keyof SettingValues)[];

function toSettings(record: SettingsRecord): AdminShopSettings {
  return {
    deliveryFeeToman: record.deliveryFeeToman,
    freeDeliveryThresholdToman: record.freeDeliveryThresholdToman,
    giftWrapFeeToman: record.giftWrapFeeToman,
    trackingUrlPrefix: record.trackingUrlPrefix,
    revision: record.revision,
    updatedAt: record.updatedAt.toISOString(),
    updatedByName: record.updatedByName,
    deliveryConfigured: deliveryConfigured(record),
  };
}

export async function getShopSettings({ db }: ShopSettingsDeps): Promise<AdminShopSettings> {
  return toSettings(await repository.readSettings(db));
}

/** Whether checkout can open; readable by the Orders page, which shows the checkout-closed alert. */
export async function getCheckoutStatus({ db }: ShopSettingsDeps): Promise<CheckoutStatus> {
  return { deliveryConfigured: deliveryConfigured(await repository.readSettings(db)) };
}

async function saveFields(
  { db }: ShopSettingsDeps,
  context: AuditContext,
  action: "update_delivery" | "update_gift_wrap" | "update_tracking",
  expectedUpdatedAt: string,
  next: Partial<SettingValues>,
): Promise<AdminShopSettings> {
  return auditedTransaction(db, context, async (tx: Tx) => {
    const current = await repository.lockSettings(tx);
    if (new Date(expectedUpdatedAt).getTime() !== current.updatedAt.getTime()) throw staleSettings(toSettings(current) as unknown as Record<string, unknown>);

    const changed = (Object.keys(next) as (keyof SettingValues)[]).filter((key) => current[key] !== next[key]);
    if (changed.length === 0) return { result: toSettings(current), audit: null };

    const revision = current.revision + (changed.some((key) => (AMOUNT_KEYS as readonly string[]).includes(key)) ? 1 : 0);
    await repository.applySettings(tx, next, revision, context.actorUserId);
    const saved = await repository.readSettings(tx);
    const pick = (values: SettingValues | Partial<SettingValues>) => Object.fromEntries(changed.map((key) => [key, values[key]]));
    return {
      result: toSettings(saved),
      audit: {
        action: `shop_settings.${action}`,
        entityType: "shop_settings",
        entityId: "1",
        changeSummary: { old: pick(current), new: pick(next), revision },
      },
    };
  });
}

export const saveDelivery = (deps: ShopSettingsDeps, context: AuditContext, body: DeliverySaveBody) =>
  saveFields(deps, context, "update_delivery", body.expectedUpdatedAt, { deliveryFeeToman: body.deliveryFeeToman, freeDeliveryThresholdToman: body.freeDeliveryThresholdToman });

export const saveGiftWrap = (deps: ShopSettingsDeps, context: AuditContext, body: GiftWrapSaveBody) =>
  saveFields(deps, context, "update_gift_wrap", body.expectedUpdatedAt, { giftWrapFeeToman: body.giftWrapFeeToman });

export const saveTracking = (deps: ShopSettingsDeps, context: AuditContext, body: TrackingSaveBody) =>
  saveFields(deps, context, "update_tracking", body.expectedUpdatedAt, { trackingUrlPrefix: body.trackingUrlPrefix });

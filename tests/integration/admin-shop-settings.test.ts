// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getCheckoutStatus,
  getShopSettings,
  saveDelivery,
  saveGiftWrap,
  saveTracking,
} from "../../server/services/admin-shop-settings.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the four checkout settings (admin-shop-settings spec; matrix S2–S4, S6).
dbSuite("admin shop settings", () => {
  const fx = useCatalogFixtures();
  const deps = () => ({ db: fx.db });
  let adminId: string;
  const context = () => ({ actorUserId: adminId, correlationId: "req-1" });
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; current?: Record<string, unknown> } }) => error);
  const audit = () => fx.q("SELECT * FROM admin_audit_events WHERE entity_type = 'shop_settings' ORDER BY created_at, id");

  beforeEach(async () => {
    await fx.q("UPDATE shop_settings SET delivery_fee_toman = NULL, free_delivery_threshold_toman = NULL, gift_wrap_fee_toman = NULL, tracking_url_prefix = NULL, revision = 1, updated_by = NULL, updated_at = '2026-01-01T00:00:00Z' WHERE id = 1");
    adminId = (await fx.q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ('+989129990001', now(), 'Mina', 'Rad') RETURNING id"))[0]!.id as string;
  });

  // The fixture clears users before each test, and the singleton row restricts that while it names an editor.
  afterEach(async () => {
    await fx.q("UPDATE shop_settings SET updated_by = NULL WHERE id = 1");
  });

  const delivery = async (fee: number, threshold: number, expectedUpdatedAt?: string) =>
    saveDelivery(deps(), context(), { deliveryFeeToman: fee, freeDeliveryThresholdToman: threshold, expectedUpdatedAt: expectedUpdatedAt ?? (await getShopSettings(deps())).updatedAt });
  const giftWrap = async (fee: number | null, expectedUpdatedAt?: string) =>
    saveGiftWrap(deps(), context(), { giftWrapFeeToman: fee, expectedUpdatedAt: expectedUpdatedAt ?? (await getShopSettings(deps())).updatedAt });
  const tracking = async (prefix: string | null, expectedUpdatedAt?: string) =>
    saveTracking(deps(), context(), { trackingUrlPrefix: prefix, expectedUpdatedAt: expectedUpdatedAt ?? (await getShopSettings(deps())).updatedAt });

  describe("reading", () => {
    it("shows an unconfigured shop as nulls, never zeros, with checkout closed", async () => {
      const settings = await getShopSettings(deps());
      expect(settings).toMatchObject({ deliveryFeeToman: null, freeDeliveryThresholdToman: null, giftWrapFeeToman: null, trackingUrlPrefix: null, revision: 1, updatedByName: null, deliveryConfigured: false });
      expect(await getCheckoutStatus(deps())).toEqual({ deliveryConfigured: false });
    });

    it("reports the last editor's name and opens checkout once delivery is saved", async () => {
      await delivery(0, 1_000_000);
      expect(await getShopSettings(deps())).toMatchObject({ deliveryFeeToman: 0, freeDeliveryThresholdToman: 1_000_000, updatedByName: "Mina Rad", deliveryConfigured: true });
      expect(await getCheckoutStatus(deps())).toEqual({ deliveryConfigured: true });
    });
  });

  describe("a last editor without a name", () => {
    it("is reported by phone number, so the page still says who changed the settings", async () => {
      await fx.q("UPDATE users SET given_name = NULL, family_name = NULL WHERE id = $1", [adminId]);
      await delivery(10, 20);
      expect((await getShopSettings(deps())).updatedByName).toBe("+989129990001");
    });
  });

  describe("saving and clearing (S2)", () => {
    it("stores the delivery fee and threshold together", async () => {
      await delivery(50_000, 2_000_000);
      expect(await getShopSettings(deps())).toMatchObject({ deliveryFeeToman: 50_000, freeDeliveryThresholdToman: 2_000_000 });
    });

    it("turns gift wrap on with a fee and off by clearing it", async () => {
      await giftWrap(30_000);
      expect((await getShopSettings(deps())).giftWrapFeeToman).toBe(30_000);
      await giftWrap(null);
      expect((await getShopSettings(deps())).giftWrapFeeToman).toBeNull();
    });

    it("sets and clears the tracking prefix freely", async () => {
      await tracking("https://tracking.post.ir/q=");
      expect((await getShopSettings(deps())).trackingUrlPrefix).toBe("https://tracking.post.ir/q=");
      await tracking(null);
      expect((await getShopSettings(deps())).trackingUrlPrefix).toBeNull();
    });

    it("lets the three cards save without touching each other's values", async () => {
      await delivery(1000, 5000);
      await giftWrap(700);
      await tracking("https://tracking.post.ir/q=");
      expect(await getShopSettings(deps())).toMatchObject({ deliveryFeeToman: 1000, freeDeliveryThresholdToman: 5000, giftWrapFeeToman: 700, trackingUrlPrefix: "https://tracking.post.ir/q=" });
    });
  });

  describe("revision (S3)", () => {
    it("goes up by one when an amount changes, once for a fee and threshold changed together", async () => {
      await delivery(1000, 5000);
      expect((await getShopSettings(deps())).revision).toBe(2);
      await delivery(2000, 9000);
      expect((await getShopSettings(deps())).revision).toBe(3);
      await giftWrap(700);
      expect((await getShopSettings(deps())).revision).toBe(4);
      await giftWrap(null);
      expect((await getShopSettings(deps())).revision).toBe(5);
    });

    it("does not move for the same values or for a tracking-only change", async () => {
      await delivery(1000, 5000);
      const before = await getShopSettings(deps());
      await delivery(1000, 5000);
      await giftWrap(null);
      await tracking("https://tracking.post.ir/q=");
      await tracking(null);
      expect((await getShopSettings(deps())).revision).toBe(before.revision);
    });
  });

  describe("concurrency (S4)", () => {
    it("answers 409 stale_settings with the current values when the row moved on", async () => {
      const loaded = await getShopSettings(deps());
      await delivery(1000, 5000, loaded.updatedAt);
      const error = await failure(delivery(2000, 8000, loaded.updatedAt));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "stale_settings", current: { deliveryFeeToman: 1000, freeDeliveryThresholdToman: 5000, revision: 2 } } });
      expect((await getShopSettings(deps())).deliveryFeeToman).toBe(1000);
    });

    it("is stale for any card once any other card saved, because they share one row", async () => {
      const loaded = await getShopSettings(deps());
      await tracking("https://tracking.post.ir/q=", loaded.updatedAt);
      expect(await failure(giftWrap(900, loaded.updatedAt))).toMatchObject({ data: { code: "stale_settings" } });
    });

    it("lets one of two parallel saves from the same load win, with one audit entry", async () => {
      const loaded = await getShopSettings(deps());
      const results = await Promise.all([failure(delivery(1000, 5000, loaded.updatedAt)), failure(delivery(2000, 9000, loaded.updatedAt))]);
      expect(results.filter((r) => r === null)).toHaveLength(1);
      expect(results.find((r) => r !== null)).toMatchObject({ statusCode: 409, data: { code: "stale_settings" } });
      expect(await audit()).toHaveLength(1);
    });

    it("rejects a stale no-op instead of quietly accepting it", async () => {
      const loaded = await getShopSettings(deps());
      await tracking("https://tracking.post.ir/q=", loaded.updatedAt);
      expect(await failure(tracking("https://tracking.post.ir/q=", loaded.updatedAt))).toMatchObject({ data: { code: "stale_settings" } });
    });
  });

  describe("audit (S6)", () => {
    it("writes shop_settings.update_delivery with old and new values of the changed fields and the revision", async () => {
      await delivery(1000, 5000);
      await delivery(1000, 8000);
      const rows = await audit();
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        action: "shop_settings.update_delivery",
        entity_type: "shop_settings",
        entity_id: "1",
        actor_user_id: adminId,
        outcome: "success",
        correlation_id: "req-1",
        change_summary: { old: { deliveryFeeToman: null, freeDeliveryThresholdToman: null }, new: { deliveryFeeToman: 1000, freeDeliveryThresholdToman: 5000 }, revision: 2 },
      });
      expect(rows[1]!.change_summary).toEqual({ old: { freeDeliveryThresholdToman: 5000 }, new: { freeDeliveryThresholdToman: 8000 }, revision: 3 });
    });

    it("writes update_gift_wrap and update_tracking with their own values", async () => {
      await giftWrap(700);
      await tracking("https://tracking.post.ir/q=");
      const rows = await audit();
      expect(rows.map((r) => r.action)).toEqual(["shop_settings.update_gift_wrap", "shop_settings.update_tracking"]);
      expect(rows[0]!.change_summary).toEqual({ old: { giftWrapFeeToman: null }, new: { giftWrapFeeToman: 700 }, revision: 2 });
      expect(rows[1]!.change_summary).toEqual({ old: { trackingUrlPrefix: null }, new: { trackingUrlPrefix: "https://tracking.post.ir/q=" }, revision: 2 });
    });

    it("writes nothing, and leaves the row version alone, for a save that changes nothing", async () => {
      await delivery(1000, 5000);
      const before = await getShopSettings(deps());
      const entries = (await audit()).length;
      await delivery(1000, 5000, before.updatedAt);
      await giftWrap(null, before.updatedAt);
      await tracking(null, before.updatedAt);
      expect(await audit()).toHaveLength(entries);
      expect(await getShopSettings(deps())).toEqual(before);
    });

    it("writes nothing for a refused stale save", async () => {
      const loaded = await getShopSettings(deps());
      await delivery(1000, 5000, loaded.updatedAt);
      await failure(delivery(2000, 9000, loaded.updatedAt));
      expect(await audit()).toHaveLength(1);
    });
  });
});

// @vitest-environment node
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { createPromotion, deletePromotion, disablePromotion, enablePromotion, getPromotionDetail, listAdminPromotions, savePromotion } from "../../server/services/admin-promotions.service";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import { promotionCreateSchema, promotionSaveSchema, type PromotionSaveBody } from "../../shared/schemas/admin-promotions";
import { MemoryStorage } from "./support/memory-storage";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

// Editing, enabling, disabling and deleting a Promotion (admin-promotions spec "Create and edit dialog",
// "Enable, disable, and delete" and "Audit"): the stale-copy refusal, the before/after audit, the target and
// image changes, and that each audit event commits with its change or not at all.
const NOW = new Date("2026-06-01T12:00:00.000Z");
const minute = (n: number) => new Date(NOW.getTime() + n * 60_000);
const iso = (date: Date) => date.toISOString();
const rejection = async (promise: Promise<unknown>) => (await promise.then(() => null, (error: unknown) => error)) as { statusCode?: number; data?: { code?: string } };

dbSuite("editing a promotion", () => {
  const fx = useCatalogFixtures();
  let actorId: string;
  let houseId: string;
  let otherId: string;

  const storage = new MemoryStorage();
  const deps = () => ({ db: fx.db, storage, mediaBaseUrl: MEDIA_BASE, now: () => NOW });
  const ctx = () => ({ actorUserId: actorId });
  const create = (over: Record<string, unknown> = {}) =>
    createPromotion(deps(), ctx(), promotionCreateSchema.parse({ titleFa: "بهار", titleEn: "Spring", percentage: 30, startsAt: iso(minute(-10)), endsAt: iso(minute(60)), enabled: true, ...over }));
  /** The save body the dialog would send for a Promotion it opened at `updatedAt`. */
  const body = (updatedAt: string, over: Record<string, unknown> = {}): PromotionSaveBody =>
    promotionSaveSchema.parse({ titleFa: "بهار", titleEn: "Spring", percentage: 30, startsAt: iso(minute(-10)), endsAt: iso(minute(60)), enabled: true, expectedUpdatedAt: updatedAt, ...over });
  const events = (id: string) => fx.q("SELECT action, entity_type, change_summary FROM admin_audit_events WHERE entity_id = $1 ORDER BY created_at, id", [id]);

  beforeEach(async () => {
    actorId = await fx.user();
    houseId = await fx.brand("House", "خانه");
    otherId = await fx.brand("Other", "دیگر");
  });

  describe("saving", () => {
    it("changes the fields, moves the update timestamp and records before and after for each changed field", async () => {
      const created = await create();
      const saved = await savePromotion(deps(), ctx(), created.id, body(created.updatedAt, { titleEn: "Summer", percentage: 40, showInMarquee: true }));
      expect(saved).toMatchObject({ title: { fa: "بهار", en: "Summer" }, percentage: 40 });
      expect(saved.updatedAt).not.toBe(created.updatedAt);
      const [, update] = await events(created.id);
      expect(update).toMatchObject({ action: "promotion.update", entity_type: "promotion" });
      expect(update!.change_summary).toEqual({
        titleEn: { from: "Spring", to: "Summer" },
        percentage: { from: 30, to: 40 },
        showInMarquee: { from: false, to: true },
      });
    });

    it("refuses a stale copy with the current row, keeps the earlier edit and writes nothing", async () => {
      const created = await create();
      await savePromotion(deps(), ctx(), created.id, body(created.updatedAt, { titleEn: "First admin" }));
      const error = await rejection(savePromotion(deps(), ctx(), created.id, body(created.updatedAt, { titleEn: "Second admin" })));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "stale_version" } });
      expect((await getPromotionDetail(deps(), created.id)).title.en).toBe("First admin");
      expect(await events(created.id)).toHaveLength(2); // create + the first save
    });

    it("writes no audit event and keeps the timestamp when nothing changed", async () => {
      const created = await create({ titleEn: "Same" });
      const saved = await savePromotion(deps(), ctx(), created.id, body(created.updatedAt, { titleEn: "Same" }));
      expect(saved.updatedAt).toBe(created.updatedAt);
      expect(await events(created.id)).toHaveLength(1);
    });

    it("answers 404 for a Promotion that does not exist", async () => {
      const error = await rejection(savePromotion(deps(), ctx(), "0190a000-0000-7000-8000-000000000001", body(iso(NOW))));
      expect(error).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });

    it("lists added and removed target names in both languages as they are now, and the kind change", async () => {
      const created = await create({ target: { kind: "brand", ids: [houseId] } });
      await fx.q("UPDATE brands SET name_en = 'House Renamed' WHERE id = $1", [houseId]);
      await savePromotion(deps(), ctx(), created.id, body(created.updatedAt, { target: { kind: "brand", ids: [otherId] } }));
      const [, update] = await events(created.id);
      expect(update!.change_summary).toEqual({ removed: ["خانه / House Renamed"], added: ["دیگر / Other"] });
      const detail = await getPromotionDetail(deps(), created.id);
      expect(detail.choices.map((choice) => choice.id)).toEqual([otherId]);

      const again = await savePromotion(deps(), ctx(), created.id, body(detail.updatedAt, { target: { kind: "gender", value: "men" } }));
      expect(again.target).toEqual({ kind: "gender", count: 1, value: "men" });
      const all = await events(created.id);
      expect(all[2]!.change_summary).toEqual({
        targetKind: { from: "brand", to: "gender" },
        removed: ["دیگر / Other"],
        added: ["مردانه (مردانه و یونیسکس) / Men (men and unisex)"],
      });
      const back = await savePromotion(deps(), ctx(), created.id, body(again.updatedAt, { target: { kind: "all" } }));
      expect(back.target).toEqual({ kind: "all", count: 0, value: null });
      expect(await fx.q("SELECT 1 FROM promotion_targets WHERE promotion_id = $1", [created.id])).toHaveLength(0);
    });

    it("shows the number of chosen values and the single gender in the list", async () => {
      await create({ titleEn: "Two brands", target: { kind: "brand", ids: [houseId, otherId] } });
      await create({ titleEn: "Men", target: { kind: "gender", value: "men" } });
      const { items } = await listAdminPromotions(deps(), { page: 1 });
      const byTitle = new Map(items.map((item) => [item.title.en, item.target]));
      expect(byTitle.get("Two brands")).toEqual({ kind: "brand", count: 2, value: null });
      expect(byTitle.get("Men")).toEqual({ kind: "gender", count: 1, value: "men" });
    });

    it("records an image as set, replaced and removed with its alt texts before and after", async () => {
      const upload = async () => (await uploadStagedImage({ db: fx.db, storage }, { userId: actorId }, { purpose: "promotion", body: await sharp({ create: { width: 1200, height: 600, channels: 3, background: "navy" } }).png().toBuffer() })).id;
      const created = await create();
      const first = await upload();
      const set = await savePromotion(deps(), ctx(), created.id, body(created.updatedAt, { imageMediaObjectId: first, imageAltFa: "یک", imageAltEn: "One" }));
      const second = await upload();
      const replaced = await savePromotion(deps(), ctx(), created.id, body(set.updatedAt, { imageMediaObjectId: second, imageAltFa: "دو", imageAltEn: "Two" }));
      const removed = await savePromotion(deps(), ctx(), created.id, body(replaced.updatedAt, { imageMediaObjectId: null }));
      expect(removed.updatedAt).not.toBe(replaced.updatedAt);
      const [, a, b, c] = await events(created.id);
      expect(a!.change_summary).toEqual({ image: "set", imageAltFa: { from: null, to: "یک" }, imageAltEn: { from: null, to: "One" } });
      expect(b!.change_summary).toEqual({ image: "replaced", imageAltFa: { from: "یک", to: "دو" }, imageAltEn: { from: "One", to: "Two" } });
      expect(c!.change_summary).toEqual({ image: "removed", imageAltFa: { from: "دو", to: null }, imageAltEn: { from: "Two", to: null } });
      expect(JSON.stringify([a, b, c])).not.toMatch(/objectKey|object_key|media_objects/);
    });

    it("leaves the image alone when the body omits it", async () => {
      const created = await create();
      const mediaId = (await uploadStagedImage({ db: fx.db, storage }, { userId: actorId }, { purpose: "promotion", body: await sharp({ create: { width: 900, height: 500, channels: 3, background: "teal" } }).png().toBuffer() })).id;
      const set = await savePromotion(deps(), ctx(), created.id, body(created.updatedAt, { imageMediaObjectId: mediaId, imageAltFa: "الف", imageAltEn: "A" }));
      await savePromotion(deps(), ctx(), created.id, body(set.updatedAt, { titleEn: "Renamed" }));
      expect((await getPromotionDetail(deps(), created.id)).image).toMatchObject({ mediaObjectId: mediaId, altEn: "A" });
    });

    it("lists each row with its image, or null, for the card view", async () => {
      const plain = await create({ titleEn: "Plain", titleFa: "ساده" });
      const pictured = await create({ titleEn: "Pictured", titleFa: "با تصویر" });
      const mediaId = (await uploadStagedImage({ db: fx.db, storage }, { userId: actorId }, { purpose: "promotion", body: await sharp({ create: { width: 900, height: 500, channels: 3, background: "teal" } }).png().toBuffer() })).id;
      await savePromotion(deps(), ctx(), pictured.id, body(pictured.updatedAt, { titleEn: "Pictured", titleFa: "با تصویر", imageMediaObjectId: mediaId, imageAltFa: "بنر", imageAltEn: "Banner" }));
      const { items } = await listAdminPromotions(deps(), { page: 1 });
      expect(items.find((row) => row.id === plain.id)?.image).toBeNull();
      const image = items.find((row) => row.id === pictured.id)?.image;
      expect(image).toMatchObject({ mediaObjectId: mediaId, width: 900, height: 500, altFa: "بنر", altEn: "Banner" });
      expect(image?.url.startsWith(MEDIA_BASE)).toBe(true);
      expect(JSON.stringify(items)).not.toMatch(/objectKey|object_key/);
    });

    it("rolls the change back when its audit event cannot be written", async () => {
      const created = await create();
      await fx.q("ALTER TABLE admin_audit_events ADD CONSTRAINT e2e_block_update CHECK (action <> 'promotion.update') NOT VALID");
      try {
        await expect(savePromotion(deps(), ctx(), created.id, body(created.updatedAt, { titleEn: "Never" }))).rejects.toThrow();
      } finally {
        await fx.q("ALTER TABLE admin_audit_events DROP CONSTRAINT e2e_block_update");
      }
      expect((await getPromotionDetail(deps(), created.id)).title.en).toBe("Spring");
    });
  });

  describe("enabling and disabling", () => {
    it("flips the switch, records only the two titles, and refuses a stale copy", async () => {
      const created = await create();
      const disabled = await disablePromotion(deps(), ctx(), created.id, created.updatedAt);
      expect(disabled).toMatchObject({ enabled: false, status: "disabled" });
      const stale = await rejection(enablePromotion(deps(), ctx(), created.id, created.updatedAt));
      expect(stale).toMatchObject({ statusCode: 409, data: { code: "stale_version" } });
      expect((await getPromotionDetail(deps(), created.id)).enabled).toBe(false);
      const enabled = await enablePromotion(deps(), ctx(), created.id, disabled.updatedAt);
      expect(enabled.enabled).toBe(true);
      const [, off, on] = await events(created.id);
      expect(off).toMatchObject({ action: "promotion.disable", entity_type: "promotion", change_summary: { titleFa: "بهار", titleEn: "Spring" } });
      expect(on).toMatchObject({ action: "promotion.enable", change_summary: { titleFa: "بهار", titleEn: "Spring" } });
    });

    it("refuses a switch that is already in that state", async () => {
      const created = await create();
      expect(await rejection(enablePromotion(deps(), ctx(), created.id, created.updatedAt))).toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
    });
  });

  describe("deleting", () => {
    it("removes the Promotion and its targets and records the two titles and the percentage", async () => {
      const created = await create({ target: { kind: "brand", ids: [houseId] } });
      await deletePromotion(deps(), ctx(), created.id);
      expect(await fx.q("SELECT 1 FROM promotions WHERE id = $1", [created.id])).toHaveLength(0);
      expect(await fx.q("SELECT 1 FROM promotion_targets WHERE promotion_id = $1", [created.id])).toHaveLength(0);
      const [, deleted] = await events(created.id);
      expect(deleted).toMatchObject({ action: "promotion.delete", entity_type: "promotion", change_summary: { titleFa: "بهار", titleEn: "Spring", percentage: 30 } });
      expect(await rejection(deletePromotion(deps(), ctx(), created.id))).toMatchObject({ statusCode: 404 });
    });

    it("marks a Promotion an order line references, refuses its delete and still allows disabling it", async () => {
      const created = await create();
      const free = await create({ titleEn: "Unused" });
      const { id: perfumeId } = await fx.perfume({ brandId: houseId });
      const sizeId = await fx.size(10, true);
      const mediaId = await fx.media("order-line.webp");
      const userId = await fx.user();
      await fx.q("ALTER TABLE orders DISABLE TRIGGER ALL");
      await fx.q("ALTER TABLE order_items DISABLE TRIGGER ALL");
      try {
        const [order] = await fx.q(
          `INSERT INTO orders (user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name, purchaser_phone_snapshot, delivery_province, delivery_city,
             delivery_postal_code, delivery_address_text, recipient_phone, merchandise_subtotal_toman, list_subtotal_toman, discount_toman, delivery_base_fee_toman, free_delivery_threshold_toman,
             qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected, gift_wrap_fee_toman, payable_total_toman, paid_at, promotion_savings_toman)
           VALUES ($1,'paid','fa','A','B','+989120000000','tehran','Tehran','1234567890','street','+989120000001',70,100,0,50,999999,70,false,50,false,0,120,now(),30) RETURNING id`,
          [userId],
        );
        await fx.q(
          `INSERT INTO order_items (order_id, perfume_id, bottle_size_id, perfume_slug, perfume_name_fa, perfume_name_en, size_ml, unit_price_toman, list_unit_price_toman, promotion_id, promotion_title_fa, promotion_title_en, promotion_percentage, quantity, line_subtotal_toman, image_media_object_id, image_object_key)
           VALUES ($1,$2,$3,'slug','ن','N',10,70,100,$4,'بهار','Spring',30,1,70,$5,'order.webp')`,
          [order!.id, perfumeId, sizeId, created.id, mediaId],
        );
        const items = (await listAdminPromotions(deps(), { page: 1 })).items;
        expect(items.find((row) => row.id === created.id)?.usedByOrders).toBe(true);
        expect(items.find((row) => row.id === free.id)?.usedByOrders).toBe(false);
        expect(await rejection(deletePromotion(deps(), ctx(), created.id))).toMatchObject({ statusCode: 409, data: { code: "in_use" } });
        expect(await fx.q("SELECT 1 FROM promotions WHERE id = $1", [created.id])).toHaveLength(1);
        expect(await events(created.id)).toHaveLength(1);
        expect(await disablePromotion(deps(), ctx(), created.id, created.updatedAt)).toMatchObject({ enabled: false, usedByOrders: true });
        await deletePromotion(deps(), ctx(), free.id);
        expect((await events(free.id)).map((event) => event.action)).toEqual(["promotion.create", "promotion.delete"]);
      } finally {
        await fx.q("DELETE FROM order_items");
        await fx.q("DELETE FROM orders");
        await fx.q("ALTER TABLE order_items ENABLE TRIGGER ALL");
        await fx.q("ALTER TABLE orders ENABLE TRIGGER ALL");
      }
    });

    it("answers 409 in_use and keeps the Promotion when a database reference exists", async () => {
      const created = await create();
      await fx.q("CREATE TABLE zz_promotion_ref (promotion_id uuid REFERENCES promotions(id))");
      try {
        await fx.q("INSERT INTO zz_promotion_ref (promotion_id) VALUES ($1)", [created.id]);
        expect(await rejection(deletePromotion(deps(), ctx(), created.id))).toMatchObject({ statusCode: 409, data: { code: "in_use" } });
        expect(await fx.q("SELECT 1 FROM promotions WHERE id = $1", [created.id])).toHaveLength(1);
        expect(await events(created.id)).toHaveLength(1);
      } finally {
        await fx.q("DROP TABLE zz_promotion_ref");
      }
    });
  });
});

// @vitest-environment node
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { PermissionKey } from "../../shared/constants/permissions";
import { DomainError } from "../../server/utils/domain-errors";
import { createBottleSize, deleteBottleSize, disableBottleSize, enableBottleSize, getBottleSizePricePanel, listAdminBottleSizes, saveBottleSizePrices } from "../../server/services/admin-bottle-sizes.service";
import { getPrerequisiteStatus } from "../../server/services/admin-prerequisites.service";
import { getProductDocument, publishProduct, updateProduct } from "../../server/services/admin-products.service";
import { perfumeCards } from "../../server/services/perfume-cards";
import type { AdminActor } from "../../server/services/authorization";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("admin bottle sizes", () => {
  const fx = useCatalogFixtures();
  let actorUserId: string;
  const ctx = () => ({ actorUserId, correlationId: "req-1" });
  const rejection = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as DomainError;
    }
    throw new Error("expected a rejection");
  };
  const audit = async (action: string) => await fx.q("SELECT * FROM admin_audit_events WHERE action = $1", [action]);

  beforeEach(async () => {
    actorUserId = await fx.user();
  });

  describe("create", () => {
    it("stages a disabled size and writes one audit event", async () => {
      const size = await createBottleSize({ db: fx.db }, ctx(), { sizeMl: 15 });
      expect(size).toMatchObject({ sizeMl: 15, enabled: false, pricedCount: 0 });
      const [row] = await fx.q("SELECT size_ml, enabled FROM bottle_sizes WHERE id = $1", [size.id]);
      expect(row).toMatchObject({ size_ml: 15, enabled: false });
      const [event] = await audit("bottle-size.create");
      expect(event).toMatchObject({ actor_user_id: actorUserId, entity_type: "bottle_size", entity_id: size.id, outcome: "success", correlation_id: "req-1" });
      expect(event!.change_summary).toEqual({ sizeMl: 15 });
    });

    it("rejects a duplicate size as a field error with no second row or audit event", async () => {
      await fx.size(50, true);
      const error = await rejection(createBottleSize({ db: fx.db }, ctx(), { sizeMl: 50 }));
      expect(error).toBeInstanceOf(DomainError);
      expect(error.statusCode).toBe(409);
      expect(error.data).toMatchObject({ code: "duplicate_size", fieldErrors: { sizeMl: ["duplicate_size"] } });
      expect(await fx.q("SELECT 1 FROM bottle_sizes")).toHaveLength(1);
      expect(await audit("bottle-size.create")).toHaveLength(0);
    });

    it("lets exactly one of two concurrent creates of the same size win", async () => {
      const results = await Promise.allSettled([createBottleSize({ db: fx.db }, ctx(), { sizeMl: 15 }), createBottleSize({ db: fx.db }, ctx(), { sizeMl: 15 })]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(failed.reason.data.code).toBe("duplicate_size");
      expect(await fx.q("SELECT 1 FROM bottle_sizes")).toHaveLength(1);
    });
  });

  describe("list", () => {
    it("orders by millilitres and reports status and total", async () => {
      await fx.size(100, true);
      await fx.size(15, false);
      await fx.size(50, true);
      const result = await listAdminBottleSizes({ db: fx.db }, { page: 1 });
      expect(result).toMatchObject({ total: 3, page: 1, pageSize: 20 });
      expect(result.items.map((s) => [s.sizeMl, s.enabled])).toEqual([[15, false], [50, true], [100, true]]);
    });

    it("reports how many sizes are enabled in all, whichever page is shown", async () => {
      for (let ml = 1; ml <= 25; ml += 1) await fx.size(ml, ml === 3 || ml === 24);
      expect((await listAdminBottleSizes({ db: fx.db }, { page: 1 })).enabledCount).toBe(2);
      expect((await listAdminBottleSizes({ db: fx.db }, { page: 2 })).enabledCount).toBe(2);
    });

    it("reports coverage of published perfumes and the drafts and archived ones that lack a price", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const priced = await fx.perfume({ brandId, prices: [[staged, 90_000]] });
      await fx.perfume({ brandId, availability: "unavailable" }); // published, unavailable, no 15 ml price: counts as published
      await fx.perfume({ brandId, status: "draft" });
      await fx.perfume({ brandId, status: "draft", prices: [[staged, 80_000]] });
      await fx.perfume({ brandId, status: "archived" });
      expect(priced.id).toBeTruthy();
      const [row] = (await listAdminBottleSizes({ db: fx.db }, { page: 1 })).items;
      expect(row!.coverage).toEqual({ publishedTotal: 2, publishedPriced: 1, draftMissing: 1, archivedMissing: 1 });
      expect(row!.pricedCount).toBe(2);
      expect(row!.usage).toEqual({ prices: 2, orderLines: 0 });
    });

    it("pages by 20 and returns an empty page past the end with the real total", async () => {
      for (let ml = 1; ml <= 25; ml += 1) await fx.size(ml, false);
      const second = await listAdminBottleSizes({ db: fx.db }, { page: 2 });
      expect(second.items.map((s) => s.sizeMl)).toEqual([21, 22, 23, 24, 25]);
      expect(await listAdminBottleSizes({ db: fx.db }, { page: 9 })).toMatchObject({ items: [], total: 25, page: 9 });
    });

    it("is empty when no size exists", async () => {
      expect(await listAdminBottleSizes({ db: fx.db }, { page: 1 })).toMatchObject({ items: [], total: 0 });
    });
  });

  const NO_ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const ALL: PermissionKey[] = ["view-products", "create-products", "edit-products", "manage-product-prices", "manage-product-images", "publish-products", "archive-products", "manage-product-availability"];
  const productActor = (): AdminActor => ({ userId: actorUserId, permissions: ALL, isSuper: false, has: (key) => ALL.includes(key) });
  const enabledOf = async (id: string) => (await fx.q("SELECT enabled FROM bottle_sizes WHERE id = $1", [id]))[0]!.enabled as boolean;

  describe("enable", () => {
    it("enables a staged size and audits it", async () => {
      const staged = await fx.size(15, false);
      const result = await enableBottleSize({ db: fx.db }, ctx(), staged);
      expect(result).toMatchObject({ id: staged, sizeMl: 15, enabled: true });
      expect(await enabledOf(staged)).toBe(true);
      const [event] = await audit("bottle-size.enable");
      expect(event).toMatchObject({ actor_user_id: actorUserId, entity_type: "bottle_size", entity_id: staged, outcome: "success", correlation_id: "req-1" });
      expect(event!.change_summary).toEqual({ sizeMl: 15 });
    });

    it("is refused with prices_incomplete and the count while a published perfume, even an unavailable one, lacks the price", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      await fx.perfume({ brandId, prices: [[staged, 90_000]] });
      await fx.perfume({ brandId, availability: "unavailable" });
      await fx.perfume({ brandId });
      const error = await rejection(enableBottleSize({ db: fx.db }, ctx(), staged));
      expect([error.statusCode, error.data.code, error.data.missingCount]).toEqual([422, "prices_incomplete", 2]);
      expect(await enabledOf(staged)).toBe(false);
      expect(await audit("bottle-size.enable")).toHaveLength(0);
    });

    it("is not blocked by drafts or archived perfumes, which then cannot be published until they are priced", async () => {
      const brandId = await fx.brand("Dior");
      const old = await fx.size(50, true);
      const staged = await fx.size(15, false);
      await fx.perfume({ brandId, prices: [[old, 100_000], [staged, 90_000]] });
      const draft = await fx.perfume({ brandId, status: "draft", prices: [[old, 100_000]], notes: [await fx.note("Rose", "گل")], occasions: [await fx.occasion("Party", "مهمانی")] });
      await fx.perfume({ brandId, status: "archived", prices: [[old, 100_000]] });
      await enableBottleSize({ db: fx.db }, ctx(), staged);
      expect(await enabledOf(staged)).toBe(true);
      const document = await getProductDocument({ db: fx.db }, productActor(), draft.id);
      expect(document.readiness.missing).toEqual(["prices"]);
      const published = await rejection(publishProduct({ db: fx.db }, productActor(), ctx(), draft.id, { expectedUpdatedAt: document.updatedAt }));
      expect([published.data.code, published.data.missing]).toEqual(["publication_invalid", ["prices"]]);
    });

    it("applies the same rule when a disabled size is enabled again", async () => {
      const brandId = await fx.brand("Dior");
      const size = await fx.size(30, false);
      const priced = await fx.perfume({ brandId, prices: [[size, 70_000]] });
      await enableBottleSize({ db: fx.db }, ctx(), size);
      await disableBottleSize({ db: fx.db }, ctx(), size);
      await fx.perfume({ brandId }); // published while the size was off
      const error = await rejection(enableBottleSize({ db: fx.db }, ctx(), size));
      expect([error.data.code, error.data.missingCount]).toEqual(["prices_incomplete", 1]);
      expect(priced.id).toBeTruthy();
    });

    it("answers 409 invalid_transition for an enabled size and 404 for an unknown one", async () => {
      const enabled = await fx.size(50, true);
      const already = await rejection(enableBottleSize({ db: fx.db }, ctx(), enabled));
      expect([already.statusCode, already.data.code]).toEqual([409, "invalid_transition"]);
      expect((await rejection(enableBottleSize({ db: fx.db }, ctx(), NO_ID))).statusCode).toBe(404);
      expect(await audit("bottle-size.enable")).toHaveLength(0);
    });

    it("waits for a publish that is in flight and then counts that perfume", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const draft = await fx.perfume({ brandId, status: "draft" });
      let release!: () => void;
      const hold = new Promise<void>((resolve) => (release = resolve));
      // What publishing does first: share-lock the sizes, then flip the perfume to published (uncommitted).
      const publishing = fx.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bottle_sizes FOR SHARE`);
        await tx.execute(sql`UPDATE perfumes SET status = 'published', published_at = now() WHERE id = ${draft.id}`);
        await hold;
      });
      await sleep(100);
      let settled = false;
      const enabling = enableBottleSize({ db: fx.db }, ctx(), staged).finally(() => (settled = true));
      enabling.catch(() => undefined);
      await sleep(300);
      expect(settled).toBe(false);
      release();
      await publishing;
      const error = await rejection(enabling);
      expect([error.data.code, error.data.missingCount]).toEqual(["prices_incomplete", 1]);
      expect(await enabledOf(staged)).toBe(false);
    });

    it("makes a publish that runs at the same time see the size as enabled", async () => {
      const brandId = await fx.brand("Dior");
      const old = await fx.size(50, true);
      const staged = await fx.size(15, false);
      const draft = await fx.perfume({ brandId, status: "draft", prices: [[old, 100_000]], notes: [await fx.note("Rose", "گل")], occasions: [await fx.occasion("Party", "مهمانی")] });
      const version = (await getProductDocument({ db: fx.db }, productActor(), draft.id)).updatedAt;
      let release!: () => void;
      const hold = new Promise<void>((resolve) => (release = resolve));
      // An enable that has not committed yet: it holds the size row.
      const enabling = fx.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bottle_sizes WHERE id = ${staged} FOR UPDATE`);
        await tx.execute(sql`UPDATE bottle_sizes SET enabled = true WHERE id = ${staged}`);
        await hold;
      });
      await sleep(100);
      let settled = false;
      const publishing = publishProduct({ db: fx.db }, productActor(), ctx(), draft.id, { expectedUpdatedAt: version }).finally(() => (settled = true));
      publishing.catch(() => undefined);
      await sleep(300);
      expect(settled).toBe(false);
      release();
      await enabling;
      const error = await rejection(publishing);
      expect([error.data.code, error.data.missing]).toEqual(["publication_invalid", ["prices"]]);
      expect((await fx.q("SELECT status FROM perfumes WHERE id = $1", [draft.id]))[0]!.status).toBe("draft");
    });
  });

  describe("disable", () => {
    it("disables an enabled size, keeps every price, and audits it", async () => {
      const brandId = await fx.brand("Dior");
      const size = await fx.size(50, true);
      await fx.perfume({ brandId, prices: [[size, 100_000]] });
      const result = await disableBottleSize({ db: fx.db }, ctx(), size);
      expect(result).toMatchObject({ id: size, enabled: false, pricedCount: 1 });
      expect(await fx.q("SELECT price_toman FROM perfume_size_prices WHERE bottle_size_id = $1", [size])).toHaveLength(1);
      const [event] = await audit("bottle-size.disable");
      expect(event).toMatchObject({ entity_id: size, outcome: "success" });
      expect(event!.change_summary).toEqual({ sizeMl: 50 });
    });

    it("allows disabling the last enabled size", async () => {
      const only = await fx.size(50, true);
      await disableBottleSize({ db: fx.db }, ctx(), only);
      expect(await fx.q("SELECT 1 FROM bottle_sizes WHERE enabled")).toHaveLength(0);
    });

    it("answers 409 invalid_transition for a disabled size and 404 for an unknown one", async () => {
      const staged = await fx.size(15, false);
      const error = await rejection(disableBottleSize({ db: fx.db }, ctx(), staged));
      expect([error.statusCode, error.data.code]).toEqual([409, "invalid_transition"]);
      expect((await rejection(disableBottleSize({ db: fx.db }, ctx(), NO_ID))).statusCode).toBe(404);
      expect(await audit("bottle-size.disable")).toHaveLength(0);
    });

    it("stops the size being offered in the product form while the stored price survives a product save", async () => {
      const brandId = await fx.brand("Dior");
      const kept = await fx.size(50, true);
      const dropped = await fx.size(30, true);
      const perfume = await fx.perfume({ brandId, notes: [await fx.note("Rose", "گل")], occasions: [await fx.occasion("Party", "مهمانی")], prices: [[kept, 100_000], [dropped, 70_000]] });
      await disableBottleSize({ db: fx.db }, ctx(), dropped);
      const document = await getProductDocument({ db: fx.db }, productActor(), perfume.id);
      expect(document.enabledSizes.map((s) => s.id)).toEqual([kept]);
      expect(document.readiness.ready).toBe(true);
      // The form only shows the enabled size, but it sends back the whole price map it was given.
      await updateProduct({ db: fx.db }, productActor(), ctx(), perfume.id, {
        expectedUpdatedAt: document.updatedAt,
        nameFa: document.nameFa,
        nameEn: "Renamed",
        descriptionFa: document.descriptionFa,
        descriptionEn: document.descriptionEn,
        slug: document.slug,
        brandId: document.brandId,
        noteIds: document.noteIds,
        occasionIds: document.occasionIds,
        gender: document.gender,
        temperature: document.temperature,
        detailRows: document.detailRows,
        prices: document.prices,
        images: document.images.map(({ mediaObjectId, altFa, altEn }) => ({ mediaObjectId, altFa, altEn })),
        primaryMediaObjectId: document.primaryMediaObjectId,
      });
      const prices = await fx.q("SELECT bottle_size_id, price_toman FROM perfume_size_prices WHERE perfume_id = $1 ORDER BY price_toman", [perfume.id]);
      expect(prices.map((p) => [p.bottle_size_id, Number(p.price_toman)])).toEqual([[dropped, 70_000], [kept, 100_000]]);
    });
  });

  /** An order with one line of the given size: what makes a size "used" even when no price row remains. */
  async function orderLineOf(sizeId: string, perfumeId: string) {
    const userId = await fx.user();
    const mediaId = await fx.media("order-image.webp");
    const [order] = await fx.q(
      `INSERT INTO orders (user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name, purchaser_phone_snapshot, delivery_province, delivery_city,
         delivery_postal_code, delivery_address_text, recipient_phone, merchandise_subtotal_toman, discount_toman, delivery_base_fee_toman, free_delivery_threshold_toman,
         qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected, gift_wrap_fee_toman, payable_total_toman)
       VALUES ($1,'pending_payment','fa','A','B','+989120000000','Tehran','Tehran','1234567890','street','+989120000001',100,0,50,5000,100,false,50,false,0,150) RETURNING id`,
      [userId],
    );
    await fx.q(
      `INSERT INTO order_items (order_id, perfume_id, bottle_size_id, perfume_slug, perfume_name_fa, perfume_name_en, size_ml, unit_price_toman, quantity, line_subtotal_toman, image_media_object_id, image_object_key)
       VALUES ($1,$2,$3,'slug','ن','N',30,100,1,100,$4,'order-image.webp')`,
      [order!.id, perfumeId, sizeId, mediaId],
    );
  }

  describe("delete", () => {
    it("removes a disabled size that was never used and audits it", async () => {
      const size = await fx.size(15, false);
      await deleteBottleSize({ db: fx.db }, ctx(), size);
      expect(await fx.q("SELECT 1 FROM bottle_sizes WHERE id = $1", [size])).toHaveLength(0);
      const [event] = await audit("bottle-size.delete");
      expect(event).toMatchObject({ actor_user_id: actorUserId, entity_type: "bottle_size", entity_id: size, outcome: "success", correlation_id: "req-1" });
      expect(event!.change_summary).toEqual({ sizeMl: 15 });
    });

    it("refuses an enabled size, even an unused one", async () => {
      const size = await fx.size(50, true);
      const error = await rejection(deleteBottleSize({ db: fx.db }, ctx(), size));
      expect([error.statusCode, error.data.code]).toEqual([409, "invalid_transition"]);
      expect(await fx.q("SELECT 1 FROM bottle_sizes")).toHaveLength(1);
      expect(await audit("bottle-size.delete")).toHaveLength(0);
    });

    it("answers 409 in_use for a size with a perfume price, of any perfume status, and keeps it", async () => {
      const brandId = await fx.brand("Dior");
      const size = await fx.size(15, false);
      await fx.perfume({ brandId, status: "draft", prices: [[size, 90_000]] });
      const error = await rejection(deleteBottleSize({ db: fx.db }, ctx(), size));
      expect([error.statusCode, error.data.code]).toEqual([409, "in_use"]);
      expect(await fx.q("SELECT 1 FROM bottle_sizes")).toHaveLength(1);
      expect(await audit("bottle-size.delete")).toHaveLength(0);
    });

    it("answers 409 in_use for a size that an order line references, even with no price row left", async () => {
      const brandId = await fx.brand("Dior");
      const size = await fx.size(15, false);
      const perfume = await fx.perfume({ brandId });
      await orderLineOf(size, perfume.id);
      const error = await rejection(deleteBottleSize({ db: fx.db }, ctx(), size));
      expect(error.data.code).toBe("in_use");
      const [row] = (await listAdminBottleSizes({ db: fx.db }, { page: 1 })).items;
      expect(row!.usage).toEqual({ prices: 0, orderLines: 1 });
    });

    it("answers 404 for an unknown size", async () => {
      expect((await rejection(deleteBottleSize({ db: fx.db }, ctx(), NO_ID))).statusCode).toBe(404);
    });

    it("waits for a price that is being added at the same moment and then refuses", async () => {
      const brandId = await fx.brand("Dior");
      const size = await fx.size(15, false);
      const perfume = await fx.perfume({ brandId, status: "draft" });
      let release!: () => void;
      const hold = new Promise<void>((resolve) => (release = resolve));
      // A price insert that has not committed: its foreign key holds the size row.
      const pricing = fx.db.transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES (${perfume.id}, ${size}, 90000)`);
        await hold;
      });
      await sleep(100);
      let settled = false;
      const deleting = deleteBottleSize({ db: fx.db }, ctx(), size).finally(() => (settled = true));
      deleting.catch(() => undefined);
      await sleep(300);
      expect(settled).toBe(false);
      release();
      await pricing;
      expect((await rejection(deleting)).data.code).toBe("in_use");
      expect(await fx.q("SELECT 1 FROM bottle_sizes WHERE id = $1", [size])).toHaveLength(1);
    });
  });

  describe("price panel", () => {
    const panel = (sizeId: string, query: { scope?: "missing" | "all"; page?: number } = {}) => getBottleSizePricePanel({ db: fx.db }, sizeId, { scope: "missing", page: 1, ...query });
    const save = (sizeId: string, prices: Record<string, number>, context = ctx()) => saveBottleSizePrices({ db: fx.db }, context, sizeId, { prices });
    const priceOf = async (perfumeId: string, sizeId: string) =>
      (await fx.q("SELECT price_toman FROM perfume_size_prices WHERE perfume_id = $1 AND bottle_size_id = $2", [perfumeId, sizeId]))[0]?.price_toman as string | number | undefined;
    const updatedAt = async (perfumeId: string) => (await fx.q("SELECT updated_at FROM perfumes WHERE id = $1", [perfumeId]))[0]!.updated_at as Date;

    it("lists the perfumes that lack a price, published first, then drafts, then archived, by English name", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const priced = await fx.perfume({ brandId, nameEn: "Priced", prices: [[staged, 90_000]] });
      const zed = await fx.perfume({ brandId, nameEn: "Zed", nameFa: "زد" });
      const archived = await fx.perfume({ brandId, nameEn: "Alpha", status: "archived" });
      const draft = await fx.perfume({ brandId, nameEn: "Mid", status: "draft" });
      const ann = await fx.perfume({ brandId, nameEn: "ann", availability: "unavailable" });
      const result = await panel(staged);
      expect(result.size).toEqual({ id: staged, sizeMl: 15, enabled: false });
      expect(result.coverage).toEqual({ publishedTotal: 3, publishedPriced: 1, draftMissing: 1, archivedMissing: 1 });
      expect(result.items.map((item) => item.perfumeId)).toEqual([ann.id, zed.id, draft.id, archived.id]);
      expect(result.items[0]).toEqual({ perfumeId: ann.id, name: { fa: "P-fa", en: "ann" }, status: "published", availability: "unavailable", priceToman: null });
      expect(result.total).toBe(4);
      expect(result.items.map((item) => item.perfumeId)).not.toContain(priced.id);
    });

    it("lists every perfume with its price when the scope is all", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const priced = await fx.perfume({ brandId, nameEn: "Priced", prices: [[staged, 90_000]] });
      const bare = await fx.perfume({ brandId, nameEn: "Bare" });
      const result = await panel(staged, { scope: "all" });
      expect(result.items.map((item) => [item.perfumeId, item.priceToman])).toEqual([[bare.id, null], [priced.id, 90_000]]);
    });

    it("pages by 20 and returns an empty page past the end with the real total", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      for (let i = 1; i <= 25; i += 1) await fx.perfume({ brandId, nameEn: `Perfume ${String(i).padStart(2, "0")}`, image: false });
      expect((await panel(staged, { page: 2 })).items).toHaveLength(5);
      expect(await panel(staged, { page: 9 })).toMatchObject({ items: [], total: 25, page: 9 });
    });

    it("refuses an enabled size and answers 404 for an unknown one", async () => {
      const enabled = await fx.size(50, true);
      const error = await rejection(panel(enabled));
      expect([error.statusCode, error.data.code]).toEqual([409, "invalid_transition"]);
      expect((await rejection(panel(NO_ID))).statusCode).toBe(404);
    });

    it("saves the prices, overwrites existing ones, and audits each change with its old and new value", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const a = await fx.perfume({ brandId, nameEn: "A" });
      const b = await fx.perfume({ brandId, nameEn: "B", status: "draft", prices: [[staged, 80_000]] });
      const result = await save(staged, { [a.id]: 90_000, [b.id]: 85_000 });
      expect(result).toEqual({ updated: 2 });
      expect(Number(await priceOf(a.id, staged))).toBe(90_000);
      expect(Number(await priceOf(b.id, staged))).toBe(85_000);
      const events = await audit("bottle-size.prices");
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ actor_user_id: actorUserId, entity_type: "bottle_size", entity_id: staged, outcome: "success", correlation_id: "req-1" });
      expect(events[0]!.change_summary).toEqual({ sizeMl: 15, count: 2, changes: { [a.id]: { from: null, to: 90_000 }, [b.id]: { from: 80_000, to: 85_000 } } });
    });

    it("bumps the updated time of the perfumes it changes and of no other", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const changed = await fx.perfume({ brandId, nameEn: "Changed" });
      const same = await fx.perfume({ brandId, nameEn: "Same", prices: [[staged, 70_000]] });
      const untouched = await fx.perfume({ brandId, nameEn: "Untouched" });
      const before = { changed: await updatedAt(changed.id), same: await updatedAt(same.id), untouched: await updatedAt(untouched.id) };
      await sleep(20);
      const result = await save(staged, { [changed.id]: 90_000, [same.id]: 70_000 });
      expect(result).toEqual({ updated: 1 });
      expect((await updatedAt(changed.id)).getTime()).toBeGreaterThan(before.changed.getTime());
      expect((await updatedAt(same.id)).getTime()).toBe(before.same.getTime());
      expect((await updatedAt(untouched.id)).getTime()).toBe(before.untouched.getTime());
    });

    it("changes nothing and writes no audit event when every entry already holds that price", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const a = await fx.perfume({ brandId, prices: [[staged, 70_000]] });
      expect(await save(staged, { [a.id]: 70_000 })).toEqual({ updated: 0 });
      expect(await save(staged, {})).toEqual({ updated: 0 });
      expect(await audit("bottle-size.prices")).toHaveLength(0);
    });

    it("rejects an unknown perfume as a field error and saves nothing", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const a = await fx.perfume({ brandId });
      const error = await rejection(save(staged, { [a.id]: 90_000, [NO_ID]: 50_000 }));
      expect([error.statusCode, error.data.code]).toEqual([400, "validation_failed"]);
      expect(error.data.fieldErrors).toEqual({ [`prices.${NO_ID}`]: ["not_found"] });
      expect(await priceOf(a.id, staged)).toBeUndefined();
      expect(await audit("bottle-size.prices")).toHaveLength(0);
    });

    it("refuses an enabled size and an unknown size without changing a price", async () => {
      const brandId = await fx.brand("Dior");
      const enabled = await fx.size(50, true);
      const a = await fx.perfume({ brandId });
      const error = await rejection(save(enabled, { [a.id]: 90_000 }));
      expect([error.statusCode, error.data.code]).toEqual([409, "invalid_transition"]);
      expect((await rejection(save(NO_ID, { [a.id]: 90_000 }))).statusCode).toBe(404);
      expect(await priceOf(a.id, enabled)).toBeUndefined();
    });

    it("rolls every price and update time back when the audit event cannot be written", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const a = await fx.perfume({ brandId });
      const before = await updatedAt(a.id);
      await rejection(save(staged, { [a.id]: 90_000 }, { actorUserId: NO_ID, correlationId: "req-2" })); // no such user: the audit insert fails
      expect(await priceOf(a.id, staged)).toBeUndefined();
      expect((await updatedAt(a.id)).getTime()).toBe(before.getTime());
    });

    it("makes an open product form fail with stale_version instead of dropping the price it did not know about", async () => {
      const brandId = await fx.brand("Dior");
      const old = await fx.size(50, true);
      const staged = await fx.size(15, false);
      const perfume = await fx.perfume({ brandId, notes: [await fx.note("Rose", "گل")], occasions: [await fx.occasion("Party", "مهمانی")], prices: [[old, 100_000]] });
      const opened = await getProductDocument({ db: fx.db }, productActor(), perfume.id);
      await sleep(20);
      await save(staged, { [perfume.id]: 90_000 });
      const stale = await rejection(
        updateProduct({ db: fx.db }, productActor(), ctx(), perfume.id, {
          expectedUpdatedAt: opened.updatedAt,
          nameFa: opened.nameFa,
          nameEn: "Renamed",
          descriptionFa: opened.descriptionFa,
          descriptionEn: opened.descriptionEn,
          slug: opened.slug,
          brandId: opened.brandId,
          noteIds: opened.noteIds,
          occasionIds: opened.occasionIds,
          gender: opened.gender,
          temperature: opened.temperature,
          detailRows: opened.detailRows,
          prices: opened.prices,
          images: opened.images.map(({ mediaObjectId, altFa, altEn }) => ({ mediaObjectId, altFa, altEn })),
          primaryMediaObjectId: opened.primaryMediaObjectId,
        }),
      );
      expect([stale.statusCode, stale.data.code]).toEqual([409, "stale_version"]);
      expect(Number(await priceOf(perfume.id, staged))).toBe(90_000);
    });

    it("lets an enable that arrives during a save wait for it, then count the new prices", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const perfume = await fx.perfume({ brandId });
      let release!: () => void;
      const hold = new Promise<void>((resolve) => (release = resolve));
      // A bulk save in flight: the size is share-locked and the price is written, not yet committed.
      const saving = fx.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM bottle_sizes WHERE id = ${staged} FOR SHARE`);
        await tx.execute(sql`INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES (${perfume.id}, ${staged}, 90000)`);
        await hold;
      });
      await sleep(100);
      let settled = false;
      const enabling = enableBottleSize({ db: fx.db }, ctx(), staged).finally(() => (settled = true));
      enabling.catch(() => undefined);
      await sleep(300);
      expect(settled).toBe(false);
      release();
      await saving;
      expect(await enabling).toMatchObject({ id: staged, enabled: true });
    });
  });

  describe("effects on the storefront, the checklist and the options", () => {
    const MEDIA = "https://media.test/perfume-public";
    const bottleSizeItem = async () => (await getPrerequisiteStatus({ db: fx.db }, "products")).items.find((item) => item.key === "bottle-size");

    it("derives the storefront \"From\" price from the enabled sizes only and drops a perfume left with none", async () => {
      const brandId = await fx.brand("Dior");
      const kept = await fx.size(50, true);
      const other = await fx.size(30, true);
      const perfume = await fx.perfume({ brandId, prices: [[kept, 100_000], [other, 70_000]] });
      const from = async () => (await perfumeCards(fx.db, [perfume.id], MEDIA))[0]?.fromPriceToman;
      expect(await from()).toBe(70_000);
      await disableBottleSize({ db: fx.db }, ctx(), other);
      expect(await from()).toBe(100_000);
      await disableBottleSize({ db: fx.db }, ctx(), kept);
      expect(await from()).toBeUndefined(); // no enabled size left: not shown rather than half-shown
      await enableBottleSize({ db: fx.db }, ctx(), other);
      expect(await from()).toBe(70_000);
    });

    it("ticks and unticks the Products checklist item with the last enabled size", async () => {
      expect(await bottleSizeItem()).toEqual({ key: "bottle-size", met: false });
      const size = await fx.size(50, false);
      expect(await bottleSizeItem()).toEqual({ key: "bottle-size", met: false });
      await enableBottleSize({ db: fx.db }, ctx(), size);
      expect(await bottleSizeItem()).toEqual({ key: "bottle-size", met: true });
      await disableBottleSize({ db: fx.db }, ctx(), size);
      expect(await bottleSizeItem()).toEqual({ key: "bottle-size", met: false });
    });

    it("drops a disabled size from a perfume's product form; with no size enabled the prices requirement cannot be met", async () => {
      const brandId = await fx.brand("Dior");
      const size = await fx.size(50, true);
      const perfume = await fx.perfume({ brandId, notes: [await fx.note("Rose", "گل")], occasions: [await fx.occasion("Party", "مهمانی")], prices: [[size, 100_000]] });
      expect((await getProductDocument({ db: fx.db }, productActor(), perfume.id)).enabledSizes.map((s) => s.sizeMl)).toEqual([50]);
      await disableBottleSize({ db: fx.db }, ctx(), size);
      const document = await getProductDocument({ db: fx.db }, productActor(), perfume.id);
      expect(document.enabledSizes).toEqual([]);
      // With nothing to sell the rule is unmet (publication-readiness), so a published perfume cannot be saved until a size is enabled again.
      expect(document.readiness.missing).toEqual(["prices"]);
    });
  });
});

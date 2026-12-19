// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { collectGarbage } from "../../server/services/media-gc.service";
import { deleteMediaIfUnreferenced } from "../../server/repositories/media.repository";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

dbSuite("media garbage collection", () => {
  const fx = useCatalogFixtures();
  let storage: MemoryStorage;
  let n = 0;
  const run = (options: Parameters<typeof collectGarbage>[1] = {}) => collectGarbage({ db: fx.db, storage }, options);
  const rows = async () => (await fx.q("SELECT object_key FROM media_objects ORDER BY object_key")).map((r) => r.object_key as string);

  /** A registered object with a stored file, `hours` old. */
  async function media(bucket: "private" | "public", hours: number, label = "x") {
    n += 1;
    const key = `${bucket === "private" ? "staging" : "images"}/${label}-${n}.webp`;
    const [row] = await fx.q(
      "INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height, created_at) VALUES ($1,$2,'image/webp',100,10,10, now() - ($3 || ' hours')::interval) RETURNING id",
      [bucket, key, String(hours)],
    );
    await storage.put(bucket, key, Buffer.from("bytes"), "image/webp");
    return { id: row!.id as string, key };
  }

  beforeEach(() => {
    storage = new MemoryStorage();
  });

  it("deletes an unattached upload older than 24 hours: the registry row and the stored object", async () => {
    const old = await media("private", 25);
    const summary = await run();
    expect(summary).toMatchObject({ deleted: 1, storageFailures: 0 });
    expect(await rows()).toEqual([]);
    expect(storage.has("private", old.key)).toBe(false);
  });

  it("keeps an unattached upload younger than 24 hours, so an admin still filling in a form loses nothing", async () => {
    const fresh = await media("private", 23);
    expect(await run()).toMatchObject({ deleted: 0 });
    expect(await rows()).toEqual([fresh.key]);
    expect(storage.has("private", fresh.key)).toBe(true);
  });

  it("deletes a detached image (public, no owner any more) the same way", async () => {
    const detached = await media("public", 30);
    await run();
    expect(await rows()).toEqual([]);
    expect(storage.has("public", detached.key)).toBe(false);
  });

  describe("never deletes an object that something still references, however old", () => {
    const longAgo = 24 * 400;
    it("a brand's image", async () => {
      const m = await media("public", longAgo);
      await fx.q("INSERT INTO brands (name_en, image_media_object_id, image_alt_fa, image_alt_en, search_text) VALUES ('B', $1, 'a', 'a', 'b')", [m.id]);
      expect(await run()).toMatchObject({ deleted: 0 });
      expect(storage.has("public", m.key)).toBe(true);
    });

    it("a scent note's image", async () => {
      const m = await media("public", longAgo);
      await fx.q("INSERT INTO scent_notes (name_fa, name_en, image_media_object_id, image_alt_fa, image_alt_en, search_text) VALUES ('ن','N', $1, 'a', 'a', 'n')", [m.id]);
      expect(await run()).toMatchObject({ deleted: 0 });
      expect(storage.has("public", m.key)).toBe(true);
    });

    it("a perfume's image, including a draft's private one", async () => {
      const brandId = await fx.brand("House");
      const perfume = await fx.perfume({ brandId, status: "draft", image: false });
      const priv = await media("private", longAgo);
      await fx.q("INSERT INTO perfume_images (perfume_id, media_object_id, position, is_primary) VALUES ($1,$2,0,true)", [perfume.id, priv.id]);
      expect(await run()).toMatchObject({ deleted: 0 });
      expect(storage.has("private", priv.key)).toBe(true);
    });

    it("an image shown by an order line (the order-line reference is what protects order history)", async () => {
      const brandId = await fx.brand("House");
      const perfume = await fx.perfume({ brandId, image: false });
      const size = await fx.size(30, true);
      const userId = await fx.user();
      const m = await media("public", longAgo);
      const [order] = await fx.q(
        `INSERT INTO orders (user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name, purchaser_phone_snapshot, delivery_province, delivery_city,
           delivery_postal_code, delivery_address_text, recipient_phone, merchandise_subtotal_toman, list_subtotal_toman, discount_toman, delivery_base_fee_toman, free_delivery_threshold_toman,
           qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected, gift_wrap_fee_toman, payable_total_toman)
         VALUES ($1,'pending_payment','fa','A','B','+989120000000','tehran','Tehran','1234567890','street','+989120000001',100,100,0,50,5000,100,false,50,false,0,150) RETURNING id`,
        [userId],
      );
      await fx.q(
        `INSERT INTO order_items (order_id, perfume_id, bottle_size_id, perfume_slug, perfume_name_fa, perfume_name_en, size_ml, unit_price_toman, list_unit_price_toman, quantity, line_subtotal_toman, image_media_object_id, image_object_key)
         VALUES ($1,$2,$3,'slug','ن','N',30,100,100,1,100,$4,$5)`,
        [order!.id, perfume.id, size, m.id, m.key],
      );
      expect(await run()).toMatchObject({ deleted: 0 });
      expect(await rows()).toContain(m.key);
      expect(storage.has("public", m.key)).toBe(true);
    });

    it("a blog article's cover image and inline images (including private draft ones), until the article is deleted", async () => {
      const cover = await media("private", longAgo, "blog-cover");
      const inline = await media("private", longAgo, "blog-inline");
      const [article] = await fx.q(
        "INSERT INTO blog_articles (title_en, cover_media_object_id) VALUES ('Winter Guide', $1) RETURNING id",
        [cover.id],
      );
      await fx.q("INSERT INTO blog_article_media (article_id, locale, media_object_id) VALUES ($1, 'fa', $2)", [article!.id, inline.id]);
      expect(await run()).toMatchObject({ deleted: 0 });
      expect(await rows()).toEqual([cover.key, inline.key].sort());
      expect(storage.has("private", cover.key)).toBe(true);
      expect(storage.has("private", inline.key)).toBe(true);

      // Once the article is hard-deleted, `blog_article_media` cascades and both become reclaimable.
      await fx.q("DELETE FROM blog_articles WHERE id = $1", [article!.id]);
      expect(await run()).toMatchObject({ deleted: 2, storageFailures: 0 });
      expect(await rows()).toEqual([]);
      expect(storage.has("private", cover.key)).toBe(false);
      expect(storage.has("private", inline.key)).toBe(false);
    });

    it("and removes only the unreferenced ones when both kinds exist", async () => {
      const kept = await media("public", longAgo);
      await fx.q("INSERT INTO brands (name_en, image_media_object_id, image_alt_fa, image_alt_en, search_text) VALUES ('B', $1, 'a', 'a', 'b')", [kept.id]);
      const gone = await media("private", longAgo);
      expect(await run()).toMatchObject({ deleted: 1 });
      expect(await rows()).toEqual([kept.key]);
      expect(storage.has("private", gone.key)).toBe(false);
    });
  });

  it("deletes the registry row before the stored object, so a half-finished run never leaves a row pointing at nothing", async () => {
    const m = await media("private", 30);
    const seen: boolean[] = [];
    storage.remove = async (bucket, key) => {
      seen.push((await fx.q("SELECT 1 FROM media_objects WHERE object_key = $1", [key])).length === 0);
      MemoryStorage.prototype.remove.call(storage, bucket, key);
    };
    await run();
    expect(seen).toEqual([true]);
    expect(storage.has("private", m.key)).toBe(false);
  });

  it("reports an object it could not delete from storage, after its registry row is already gone", async () => {
    await media("private", 30);
    storage.remove = async () => {
      throw new Error("storage unavailable");
    };
    const summary = await run();
    expect(summary).toMatchObject({ deleted: 1, storageFailures: 1 });
    expect(summary.failedKeys).toHaveLength(1);
    expect(await rows()).toEqual([]);
  });

  it("is safe to run again: the second run finds nothing", async () => {
    await media("private", 30);
    await media("public", 40);
    expect(await run()).toMatchObject({ deleted: 2 });
    expect(await run()).toMatchObject({ candidates: 0, deleted: 0, storageFailures: 0 });
  });

  it("works through more candidates than one batch", async () => {
    for (let i = 0; i < 7; i += 1) await media("private", 30);
    expect(await run({ batchSize: 3 })).toMatchObject({ deleted: 7 });
    expect(await rows()).toEqual([]);
  });

  it("honours the age limit, and a dry run reports without deleting anything", async () => {
    const older = await media("private", 50);
    const newer = await media("private", 30);
    const dry = await run({ olderThanHours: 40, dryRun: true });
    expect(dry).toMatchObject({ dryRun: true, candidates: 1, deleted: 0 });
    expect(await rows()).toEqual([older.key, newer.key].sort());
    expect(await run({ olderThanHours: 40 })).toMatchObject({ deleted: 1 });
    expect(await rows()).toEqual([newer.key]);
  });

  it("never deletes an object that became referenced after it was selected", async () => {
    const m = await media("public", 30);
    await fx.q("INSERT INTO brands (name_en, image_media_object_id, image_alt_fa, image_alt_en, search_text) VALUES ('B', $1, 'a', 'a', 'b')", [m.id]);
    expect(await deleteMediaIfUnreferenced(fx.db, m.id)).toBeNull();
    expect(await rows()).toEqual([m.key]);
  });
});

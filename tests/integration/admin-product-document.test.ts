// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { PermissionKey } from "../../shared/constants/permissions";
import type { ProductDocument } from "../../shared/schemas/admin-products";
import { createProduct, getProductDocument, updateProduct } from "../../server/services/admin-products.service";
import type { AdminActor } from "../../server/services/authorization";
import type { DomainError } from "../../server/utils/domain-errors";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

const BASE = "https://media.test/perfume-public";
const ABSENT = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const EDITOR: PermissionKey[] = ["view-products", "create-products", "edit-products"];

dbSuite("admin product document", () => {
  const fx = useCatalogFixtures();
  let userId: string;
  const deps = () => ({ db: fx.db, mediaBaseUrl: BASE });
  const actor = (permissions: PermissionKey[] = EDITOR): AdminActor => ({ userId, permissions, has: (key) => permissions.includes(key) });
  const ctx = () => ({ actorUserId: userId, correlationId: "req-1" });
  /** What the form sends for a draft: the parsed shape with defaults. */
  const doc = (over: Partial<ProductDocument> = {}): ProductDocument => ({ noteIds: [], occasionIds: [], detailRows: [], prices: {}, images: [], ...over });
  const rejection = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as DomainError;
    }
    throw new Error("expected a rejection");
  };
  const audit = async (action: string) => await fx.q("SELECT * FROM admin_audit_events WHERE action = $1 ORDER BY created_at", [action]);
  const perfumeRow = async (id: string) => (await fx.q("SELECT * FROM perfumes WHERE id = $1", [id]))[0]!;
  const slugRows = async (id: string) => await fx.q("SELECT slug, is_current FROM perfume_slugs WHERE perfume_id = $1 ORDER BY created_at, slug", [id]);

  beforeEach(async () => {
    userId = await fx.user();
  });

  describe("create", () => {
    it("creates a draft from a name alone, generating the slug from the English name", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Sultan Oud" }));
      expect(created).toMatchObject({ nameEn: "Sultan Oud", slug: "sultan-oud", status: "draft", availability: "available", brandId: null, noteIds: [], images: [] });
      expect(created.readiness.ready).toBe(false);
      const row = await perfumeRow(created.id);
      expect(row).toMatchObject({ slug: "sultan-oud", status: "draft", published_at: null });
      expect(await slugRows(created.id)).toEqual([{ slug: "sultan-oud", is_current: true }]);
      expect(row.search_text).toContain("sultan oud");
      const [event] = await audit("product.create");
      expect(event).toMatchObject({ actor_user_id: userId, entity_type: "perfume", entity_id: created.id, outcome: "success", correlation_id: "req-1" });
      expect(event!.change_summary).toMatchObject({ slug: "sultan-oud", status: "draft" });
    });

    it("accepts an empty draft: no names, no slug, no brand", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc());
      expect(created).toMatchObject({ nameEn: null, slug: null, brandId: null });
      expect(await slugRows(created.id)).toEqual([]);
    });

    it("stores the classification and detail rows in order, and shows the selected records with their labels", async () => {
      const brandId = await fx.brand("Tom Ford", "تام فورد");
      const note = await fx.note("Saffron", "زعفران");
      const occasion = await fx.occasion("Evening", "شب");
      const rows = [
        { labelFa: "ماندگاری", valueFa: "زیاد", labelEn: "Longevity", valueEn: "High" },
        { labelFa: "پخش", valueFa: "متوسط", labelEn: "Sillage", valueEn: "Medium" },
      ];
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameFa: "عود", nameEn: "Oud", brandId, noteIds: [note], occasionIds: [occasion], gender: "both", temperature: "warm", detailRows: rows }));
      expect(created).toMatchObject({ brandId, noteIds: [note], occasionIds: [occasion], gender: "both", temperature: "warm", detailRows: rows });
      expect(created.brand).toEqual({ id: brandId, nameEn: "Tom Ford", nameFa: "تام فورد" });
      expect(created.notes).toEqual([{ id: note, nameEn: "Saffron", nameFa: "زعفران" }]);
      expect(created.occasions).toEqual([{ id: occasion, nameEn: "Evening", nameFa: "شب" }]);
      const search = (await perfumeRow(created.id)).search_text as string;
      for (const word of ["عود", "oud", "tom ford", "تام فورد", "saffron", "زعفران", "evening", "شب"]) expect(search, word).toContain(word);
    });

    it("rejects a slug that another perfume already uses, saving nothing", async () => {
      await createProduct(deps(), actor(), ctx(), doc({ nameEn: "First", slug: "taken-slug" }));
      const error = await rejection(createProduct(deps(), actor(), ctx(), doc({ nameEn: "Second", slug: "taken-slug" })));
      expect([error.statusCode, error.data.code]).toEqual([409, "slug_taken"]);
      expect(await fx.q("SELECT 1 FROM perfumes")).toHaveLength(1);
      expect(await audit("product.create")).toHaveLength(1);
    });

    it("makes a generated slug unique with a numeric suffix instead of failing", async () => {
      const first = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Same Name" }));
      const second = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Same Name" }));
      const third = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Same Name" }));
      expect([first.slug, second.slug, third.slug]).toEqual(["same-name", "same-name-2", "same-name-3"]);
    });

    it("leaves the slug empty when the English name gives nothing to generate from", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameFa: "عود", nameEn: "—" }));
      expect(created.slug).toBeNull();
    });

    it("rejects a brand, note or occasion that does not exist as validation_failed, saving nothing", async () => {
      const note = await fx.note("Saffron", "زعفران");
      const error = await rejection(createProduct(deps(), actor(), ctx(), doc({ nameEn: "X", brandId: ABSENT, noteIds: [note, ABSENT], occasionIds: [ABSENT] })));
      expect([error.statusCode, error.data.code]).toEqual([400, "validation_failed"]);
      expect(error.data.fieldErrors).toEqual({ brandId: ["not_found"], noteIds: ["not_found"], occasionIds: ["not_found"] });
      expect(await fx.q("SELECT 1 FROM perfumes")).toHaveLength(0);
    });

    it("needs create-products for the basics, classification and detail rows", async () => {
      const error = await rejection(createProduct(deps(), actor(["view-products", "edit-products"]), ctx(), doc({ nameEn: "X" })));
      expect([error.statusCode, error.data.code, error.data.sections]).toEqual([403, "forbidden_section", ["basics"]]);
      expect(await fx.q("SELECT 1 FROM perfumes")).toHaveLength(0);
    });

    it("names every section the admin may not change, and an empty section needs no permission", async () => {
      const brandId = await fx.brand("House");
      const noPerms = actor(["view-products"]);
      const error = await rejection(createProduct(deps(), noPerms, ctx(), doc({ nameEn: "X", brandId, detailRows: [{ labelFa: "a", valueFa: "b", labelEn: "c", valueEn: "d" }], prices: { [ABSENT]: 10 } })));
      expect(error.data.sections).toEqual(["basics", "classification", "details", "prices"]);
      await expect(createProduct(deps(), actor(["create-products"]), ctx(), doc())).resolves.toBeDefined();
    });

    it("does not persist prices or images yet: the permitted admin gets section_unavailable and nothing is saved", async () => {
      const full = actor([...EDITOR, "manage-product-prices", "manage-product-images"]);
      const error = await rejection(createProduct(deps(), full, ctx(), doc({ nameEn: "X", prices: { [ABSENT]: 100 } })));
      expect([error.statusCode, error.data.code, error.data.sections]).toEqual([501, "section_unavailable", ["prices"]]);
      expect(await fx.q("SELECT 1 FROM perfumes")).toHaveLength(0);
    });
  });

  describe("read", () => {
    it("returns the document with the enabled sizes, the readiness verdict and the sections the admin may edit", async () => {
      const size30 = await fx.size(30, true);
      await fx.size(50, false);
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "X" }));
      const read = await getProductDocument(deps(), actor(["view-products", "edit-products", "manage-product-prices"]), created.id);
      expect(read.enabledSizes).toEqual([{ id: size30, sizeMl: 30 }]);
      expect(read.readiness.missing).toEqual(["names", "descriptions", "brand", "notes", "occasions", "attributes", "prices", "images"]);
      expect(read.editableSections).toEqual(["basics", "classification", "details", "prices"]);
      expect((await getProductDocument(deps(), actor(["view-products"]), created.id)).editableSections).toEqual([]);
    });

    it("answers 404 for an unknown perfume", async () => {
      expect((await rejection(getProductDocument(deps(), actor(), ABSENT))).statusCode).toBe(404);
    });
  });

  describe("update", () => {
    /** A document as the form would send it back: everything loaded, with changes applied. */
    const resend = (loaded: Awaited<ReturnType<typeof getProductDocument>>, over: Partial<ProductDocument> = {}) =>
      ({ ...doc({ nameFa: loaded.nameFa, nameEn: loaded.nameEn, descriptionFa: loaded.descriptionFa, descriptionEn: loaded.descriptionEn, slug: loaded.slug, brandId: loaded.brandId, noteIds: loaded.noteIds, occasionIds: loaded.occasionIds, gender: loaded.gender, temperature: loaded.temperature, detailRows: loaded.detailRows, prices: loaded.prices, images: loaded.images.map((image) => ({ mediaObjectId: image.mediaObjectId, altFa: image.altFa, altEn: image.altEn })), primaryMediaObjectId: loaded.primaryMediaObjectId, ...over }), expectedUpdatedAt: loaded.updatedAt });

    it("saves the changes, bumps the version, rebuilds the search text and audits the changed sections", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameFa: "قدیم", nameEn: "Old Name" }));
      const updated = await updateProduct(deps(), actor(), ctx(), created.id, resend(created, { nameFa: "جدید", nameEn: "New Name", descriptionEn: "Hello" }));
      expect(updated).toMatchObject({ nameEn: "New Name", nameFa: "جدید", descriptionEn: "Hello" });
      expect(updated.updatedAt).not.toBe(created.updatedAt);
      expect((await perfumeRow(created.id)).search_text).toContain("new name");
      const [event] = await audit("product.update");
      expect(event!.change_summary).toEqual({ sections: ["basics"] });
    });

    it("never changes an existing slug because the English name changed", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Old Name" }));
      const updated = await updateProduct(deps(), actor(), ctx(), created.id, resend(created, { nameEn: "Completely Different" }));
      expect(updated.slug).toBe("old-name");
      expect(await slugRows(created.id)).toEqual([{ slug: "old-name", is_current: true }]);
    });

    it("replaces the notes, occasions and detail rows, keeping the row order", async () => {
      const [a, b] = [await fx.note("A", "ا"), await fx.note("B", "ب")];
      const [o1, o2] = [await fx.occasion("One", "یک"), await fx.occasion("Two", "دو")];
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "X", noteIds: [a], occasionIds: [o1], detailRows: [{ labelFa: "1", valueFa: "1", labelEn: "1", valueEn: "1" }] }));
      const rows = [{ labelFa: "2", valueFa: "2", labelEn: "2", valueEn: "2" }, { labelFa: "3", valueFa: "3", labelEn: "3", valueEn: "3" }];
      const updated = await updateProduct(deps(), actor(), ctx(), created.id, resend(created, { noteIds: [b], occasionIds: [o2, o1], detailRows: rows }));
      expect([updated.noteIds, updated.occasionIds.sort(), updated.detailRows]).toEqual([[b], [o1, o2].sort(), rows]);
      expect((await audit("product.update"))[0]!.change_summary).toEqual({ sections: ["classification", "details"] });
    });

    it("answers stale_version with the current document when the perfume changed since it was loaded, saving nothing", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Mine" }));
      await updateProduct(deps(), actor(), ctx(), created.id, resend(created, { nameEn: "Theirs" }));
      const error = await rejection(updateProduct(deps(), actor(), ctx(), created.id, resend(created, { nameEn: "Lost" })));
      expect([error.statusCode, error.data.code]).toEqual([409, "stale_version"]);
      expect(error.data.current).toMatchObject({ id: created.id, nameEn: "Theirs" });
      expect((await perfumeRow(created.id)).name_en).toBe("Theirs");
    });

    it("treats a save with nothing changed as a no-op: same version, no audit event", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "X" }));
      const again = await updateProduct(deps(), actor(), ctx(), created.id, resend(created));
      expect(again.updatedAt).toBe(created.updatedAt);
      expect(await audit("product.update")).toHaveLength(0);
    });

    it("needs edit-products for the basics: another permission cannot change them (403 forbidden_section), but unchanged sections are fine", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Mine" }));
      const pricesOnly = actor(["view-products", "manage-product-prices"]);
      const error = await rejection(updateProduct(deps(), pricesOnly, ctx(), created.id, resend(created, { nameEn: "Changed" })));
      expect([error.statusCode, error.data.code, error.data.sections]).toEqual([403, "forbidden_section", ["basics"]]);
      expect((await perfumeRow(created.id)).name_en).toBe("Mine");
      await expect(updateProduct(deps(), pricesOnly, ctx(), created.id, resend(created))).resolves.toBeDefined();
    });

    it("answers 404 for an unknown perfume", async () => {
      const error = await rejection(updateProduct(deps(), actor(), ctx(), ABSENT, { ...doc(), expectedUpdatedAt: new Date().toISOString() }));
      expect(error.statusCode).toBe(404);
    });

    it("rejects an unknown brand on update, saving nothing", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "X" }));
      const error = await rejection(updateProduct(deps(), actor(), ctx(), created.id, resend(created, { brandId: ABSENT })));
      expect(error.data.fieldErrors).toEqual({ brandId: ["not_found"] });
      expect((await perfumeRow(created.id)).brand_id).toBeNull();
    });

    describe("slug", () => {
      it("replaces the slug of a perfume that was never published and frees the old one for others", async () => {
        const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Draft", slug: "first-slug" }));
        const updated = await updateProduct(deps(), actor(), ctx(), created.id, resend(created, { slug: "second-slug" }));
        expect(updated.slug).toBe("second-slug");
        expect(await slugRows(created.id)).toEqual([{ slug: "second-slug", is_current: true }]);
        await expect(createProduct(deps(), actor(), ctx(), doc({ nameEn: "Other", slug: "first-slug" }))).resolves.toBeDefined();
      });

      it("keeps the old slug as history once the perfume has been published, and nobody else may take it", async () => {
        const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Live", slug: "live-one" }));
        await fx.q("UPDATE perfumes SET published_at = now() WHERE id = $1", [created.id]);
        const updated = await updateProduct(deps(), actor(), ctx(), created.id, resend(created, { slug: "live-two" }));
        expect(updated.slug).toBe("live-two");
        expect(await slugRows(created.id)).toEqual([{ slug: "live-one", is_current: false }, { slug: "live-two", is_current: true }]);
        const error = await rejection(createProduct(deps(), actor(), ctx(), doc({ nameEn: "Thief", slug: "live-one" })));
        expect(error.data.code).toBe("slug_taken");
      });

      it("refuses a new slug that is already used, leaving the canonical slug alone", async () => {
        await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Other", slug: "other-slug" }));
        const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Mine", slug: "my-slug" }));
        const error = await rejection(updateProduct(deps(), actor(), ctx(), created.id, resend(created, { slug: "other-slug" })));
        expect(error.data.code).toBe("slug_taken");
        expect((await perfumeRow(created.id)).slug).toBe("my-slug");
      });

      it("does not allow clearing the slug of a perfume that has been published", async () => {
        const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Live", slug: "live-one" }));
        await fx.q("UPDATE perfumes SET published_at = now() WHERE id = $1", [created.id]);
        const error = await rejection(updateProduct(deps(), actor(), ctx(), created.id, resend(created, { slug: null, nameEn: null })));
        expect([error.statusCode, error.data.code, error.data.fieldErrors]).toEqual([400, "validation_failed", { slug: ["required"] }]);
        expect((await perfumeRow(created.id)).slug).toBe("live-one");
      });

      it("regenerates an emptied slug from the English name for a draft", async () => {
        const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Alpha Beta", slug: "custom" }));
        const updated = await updateProduct(deps(), actor(), ctx(), created.id, resend(created, { slug: null }));
        expect(updated.slug).toBe("alpha-beta");
      });
    });

    it("holds a published perfume to the publication rules: a save that leaves it incomplete is publication_invalid and changes nothing", async () => {
      const brandId = await fx.brand("House");
      const published = await fx.perfume({ brandId, nameEn: "Live", nameFa: "زنده", status: "published" });
      const loaded = await getProductDocument(deps(), actor(), published.id);
      const error = await rejection(updateProduct(deps(), actor(), ctx(), published.id, resend(loaded, { nameEn: "Renamed" })));
      expect([error.statusCode, error.data.code]).toEqual([422, "publication_invalid"]);
      expect(error.data.missing).toEqual(expect.arrayContaining(["occasions", "prices"]));
      expect((await perfumeRow(published.id)).name_en).toBe("Live");
    });

    it("rolls the whole save back when the audit event cannot be written", async () => {
      const created = await createProduct(deps(), actor(), ctx(), doc({ nameEn: "Before" }));
      const bad = { actorUserId: "00000000-0000-0000-0000-000000000000" };
      await expect(updateProduct(deps(), actor(), bad, created.id, resend(created, { nameEn: "After", noteIds: [] }))).rejects.toThrow();
      expect((await perfumeRow(created.id)).name_en).toBe("Before");
    });
  });
});

// @vitest-environment node
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import type { PermissionKey } from "../../shared/constants/permissions";
import type { ProductDocument } from "../../shared/schemas/admin-products";
import { archiveProduct, createProduct, getProductDocument, publishProduct, restoreProduct, setProductAvailability, updateProduct } from "../../server/services/admin-products.service";
import type { AdminActor } from "../../server/services/authorization";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import type { DomainError } from "../../server/utils/domain-errors";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

const BASE = "https://media.test/perfume-public";
const ALL: PermissionKey[] = ["view-products", "create-products", "edit-products", "manage-product-prices", "manage-product-images", "publish-products", "archive-products", "manage-product-availability"];

// The lifecycle of a perfume (admin-products spec, "Lifecycle"): publish, archive, restore and availability.
dbSuite("admin product state actions", () => {
  const fx = useCatalogFixtures();
  let userId: string;
  let storage: MemoryStorage;
  const deps = () => ({ db: fx.db, mediaBaseUrl: BASE, storage });
  const actor = (permissions: PermissionKey[] = ALL): AdminActor => ({ userId, permissions, isSuper: false, has: (key) => permissions.includes(key) });
  const ctx = () => ({ actorUserId: userId, correlationId: "req-1" });
  const rejection = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as DomainError;
    }
    throw new Error("expected a rejection");
  };
  const audit = async (action: string) => await fx.q("SELECT * FROM admin_audit_events WHERE action = $1 ORDER BY created_at", [action]);
  const row = async (id: string) => (await fx.q("SELECT * FROM perfumes WHERE id = $1", [id]))[0]!;
  const png = () => sharp({ create: { width: 60, height: 40, channels: 3, background: "purple" } }).png().toBuffer();

  /** A draft that meets every publication requirement, with its image still staged (private). */
  async function readyDraft(over: Partial<ProductDocument> = {}) {
    const size = (await fx.q("SELECT id FROM bottle_sizes WHERE enabled LIMIT 1"))[0]?.id ?? (await fx.size(50, true));
    const upload = (await uploadStagedImage({ db: fx.db, storage }, { userId }, { purpose: "product", body: await png() })).id;
    return createProduct(deps(), actor(), ctx(), {
      nameFa: "عود",
      nameEn: "Oud",
      descriptionFa: "توضیح",
      descriptionEn: "About",
      brandId: await fx.brand(`House ${Math.random()}`),
      noteIds: [await fx.note(`Note ${Math.random()}`, "یادداشت")],
      occasionIds: [await fx.occasion(`Occasion ${Math.random()}`, "مناسبت")],
      gender: "both",
      temperature: "warm",
      detailRows: [],
      prices: { [size]: 1_500_000 },
      images: [{ mediaObjectId: upload, altFa: "ا", altEn: "a" }],
      ...over,
    });
  }

  beforeEach(async () => {
    userId = await fx.user();
    storage = new MemoryStorage();
  });

  describe("publish", () => {
    it("publishes a complete draft: status, first publication time, public images, audit event", async () => {
      const draft = await readyDraft();
      const privateKey = (await fx.q("SELECT object_key FROM media_objects WHERE id = $1", [draft.images[0]!.mediaObjectId]))[0]!.object_key as string;
      const published = await publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      expect(published).toMatchObject({ id: draft.id, status: "published", availability: "available" });
      const stored = await row(draft.id);
      expect(stored.status).toBe("published");
      expect(stored.published_at).toBeInstanceOf(Date);
      expect(published.updatedAt).not.toBe(draft.updatedAt);
      // The images were private while a draft; publishing makes them public and removes the staging copy.
      const media = (await fx.q("SELECT bucket, object_key FROM media_objects WHERE id = $1", [draft.images[0]!.mediaObjectId]))[0]!;
      expect(media.bucket).toBe("public");
      expect(storage.has("public", media.object_key as string)).toBe(true);
      expect(storage.has("private", privateKey)).toBe(false);
      expect(published.images[0]!.previewUrl).toBe(`${BASE}/${media.object_key}`);
      const [event] = await audit("product.publish");
      expect(event).toMatchObject({ actor_user_id: userId, entity_type: "perfume", entity_id: draft.id, outcome: "success", correlation_id: "req-1" });
      expect(event!.change_summary).toMatchObject({ status: { from: "draft", to: "published" } });
    });

    it("rejects an incomplete draft with publication_invalid and the missing keys, changing nothing", async () => {
      const draft = await createProduct(deps(), actor(), ctx(), { nameEn: "Half", noteIds: [], occasionIds: [], detailRows: [], prices: {}, images: [] });
      const error = await rejection(publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt }));
      expect([error.statusCode, error.data.code]).toEqual([422, "publication_invalid"]);
      expect(error.data.missing).toEqual(expect.arrayContaining(["names", "descriptions", "brand", "notes", "occasions", "attributes", "prices", "images"]));
      expect(error.data.fieldErrors).toHaveProperty("nameFa");
      expect(await row(draft.id)).toMatchObject({ status: "draft", published_at: null });
      expect(await audit("product.publish")).toHaveLength(0);
    });

    it("leaves the images private when the publication rules fail", async () => {
      const draft = await readyDraft({ descriptionEn: null });
      const error = await rejection(publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt }));
      expect(error.data.missing).toEqual(["descriptions"]);
      expect((await fx.q("SELECT bucket FROM media_objects WHERE id = $1", [draft.images[0]!.mediaObjectId]))[0]!.bucket).toBe("private");
    });

    it("refuses a published, archived or missing perfume with invalid_transition / not_found", async () => {
      const draft = await readyDraft();
      const published = await publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const again = await rejection(publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: published.updatedAt }));
      expect([again.statusCode, again.data.code]).toEqual([409, "invalid_transition"]);
      const archived = await archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: published.updatedAt });
      const fromArchived = await rejection(publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: archived.updatedAt }));
      expect([fromArchived.statusCode, fromArchived.data.code]).toEqual([409, "invalid_transition"]);
      const missing = await rejection(publishProduct(deps(), actor(), ctx(), "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", { expectedUpdatedAt: draft.updatedAt }));
      expect(missing.statusCode).toBe(404);
    });

    it("keeps the first publication time after archive, restore and a second publish", async () => {
      const draft = await readyDraft();
      const published = await publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const firstPublishedAt = (await row(draft.id)).published_at as Date;
      const archived = await archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: published.updatedAt });
      const restored = await restoreProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: archived.updatedAt });
      await publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: restored.updatedAt });
      expect(((await row(draft.id)).published_at as Date).getTime()).toBe(firstPublishedAt.getTime());
    });

    it("rejects a stale version with the current document, changing nothing", async () => {
      const draft = await readyDraft();
      const error = await rejection(publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: "2020-01-01T00:00:00.000Z" }));
      expect([error.statusCode, error.data.code]).toEqual([409, "stale_version"]);
      expect(error.data.current).toMatchObject({ id: draft.id, status: "draft" });
      expect((await row(draft.id)).status).toBe("draft");
    });

    it("rolls everything back when the audit event cannot be written", async () => {
      const draft = await readyDraft();
      await expect(publishProduct(deps(), actor(), { actorUserId: "00000000-0000-0000-0000-000000000000" }, draft.id, { expectedUpdatedAt: draft.updatedAt })).rejects.toThrow();
      expect(await row(draft.id)).toMatchObject({ status: "draft", published_at: null });
    });
  });

  describe("archive and restore", () => {
    it("archives a draft and a published perfume, keeping everything else, with an audit event each", async () => {
      const draft = await readyDraft();
      const archivedDraft = await archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      expect(archivedDraft.status).toBe("archived");
      const other = await readyDraft();
      const published = await publishProduct(deps(), actor(), ctx(), other.id, { expectedUpdatedAt: other.updatedAt });
      const archivedPublished = await archiveProduct(deps(), actor(), ctx(), other.id, { expectedUpdatedAt: published.updatedAt });
      expect(archivedPublished).toMatchObject({ status: "archived", slug: other.slug, nameEn: "Oud" });
      const events = await audit("product.archive");
      expect(events.map((e) => e.change_summary)).toEqual([{ status: { from: "draft", to: "archived" } }, { status: { from: "published", to: "archived" } }]);
    });

    it("refuses to archive an archived perfume", async () => {
      const draft = await readyDraft();
      const archived = await archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const error = await rejection(archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: archived.updatedAt }));
      expect([error.statusCode, error.data.code]).toEqual([409, "invalid_transition"]);
      expect(await audit("product.archive")).toHaveLength(1);
    });

    it("restores an archived perfume as a draft, and refuses to restore anything else", async () => {
      const draft = await readyDraft();
      const refused = await rejection(restoreProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt }));
      expect([refused.statusCode, refused.data.code]).toEqual([409, "invalid_transition"]);
      const archived = await archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const restored = await restoreProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: archived.updatedAt });
      expect(restored.status).toBe("draft");
      expect((await audit("product.restore"))[0]!.change_summary).toEqual({ status: { from: "archived", to: "draft" } });
    });

    it("rejects a stale version on archive and restore", async () => {
      const draft = await readyDraft();
      const stale = await rejection(archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: "2020-01-01T00:00:00.000Z" }));
      expect(stale.data.code).toBe("stale_version");
      const archived = await archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const staleRestore = await rejection(restoreProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt }));
      expect(staleRestore.data.code).toBe("stale_version");
      expect((await row(draft.id)).status).toBe(archived.status);
    });

    it("lets an archived perfume be edited and republished only after the full rules pass again", async () => {
      const draft = await readyDraft();
      const archived = await archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const restored = await restoreProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: archived.updatedAt });
      const cleared = await updateProduct(deps(), actor(), ctx(), draft.id, { ...restoredBody(restored), brandId: null, expectedUpdatedAt: restored.updatedAt });
      const error = await rejection(publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: cleared.updatedAt }));
      expect(error.data.missing).toEqual(["brand"]);
    });
  });

  describe("availability", () => {
    it("marks a published perfume unavailable and available again, audited with the old and new value", async () => {
      const draft = await readyDraft();
      const published = await publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const off = await setProductAvailability(deps(), actor(), ctx(), draft.id, { available: false, expectedUpdatedAt: published.updatedAt });
      expect(off.availability).toBe("unavailable");
      const on = await setProductAvailability(deps(), actor(), ctx(), draft.id, { available: true, expectedUpdatedAt: off.updatedAt });
      expect(on.availability).toBe("available");
      expect((await audit("product.availability")).map((e) => e.change_summary)).toEqual([
        { availability: { from: "available", to: "unavailable" } },
        { availability: { from: "unavailable", to: "available" } },
      ]);
    });

    it("changes availability only while published", async () => {
      const draft = await readyDraft();
      const onDraft = await rejection(setProductAvailability(deps(), actor(), ctx(), draft.id, { available: false, expectedUpdatedAt: draft.updatedAt }));
      expect([onDraft.statusCode, onDraft.data.code]).toEqual([409, "invalid_transition"]);
      const archived = await archiveProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const onArchived = await rejection(setProductAvailability(deps(), actor(), ctx(), draft.id, { available: false, expectedUpdatedAt: archived.updatedAt }));
      expect(onArchived.data.code).toBe("invalid_transition");
      expect(await audit("product.availability")).toHaveLength(0);
    });

    it("treats setting the current value as no change: nothing is written or audited", async () => {
      const draft = await readyDraft();
      const published = await publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const same = await setProductAvailability(deps(), actor(), ctx(), draft.id, { available: true, expectedUpdatedAt: published.updatedAt });
      expect(same.updatedAt).toBe(published.updatedAt);
      expect(await audit("product.availability")).toHaveLength(0);
    });

    it("rejects a stale version", async () => {
      const draft = await readyDraft();
      const published = await publishProduct(deps(), actor(), ctx(), draft.id, { expectedUpdatedAt: draft.updatedAt });
      const error = await rejection(setProductAvailability(deps(), actor(), ctx(), draft.id, { available: false, expectedUpdatedAt: draft.updatedAt }));
      expect(error.data.code).toBe("stale_version");
      expect((await getProductDocument(deps(), actor(), draft.id)).availability).toBe("available");
      expect(published.status).toBe("published");
    });
  });
});

/** The save body that re-sends a loaded document unchanged. */
function restoredBody(loaded: Awaited<ReturnType<typeof getProductDocument>>) {
  return {
    nameFa: loaded.nameFa, nameEn: loaded.nameEn, descriptionFa: loaded.descriptionFa, descriptionEn: loaded.descriptionEn, slug: loaded.slug, brandId: loaded.brandId,
    noteIds: loaded.noteIds, occasionIds: loaded.occasionIds, gender: loaded.gender, temperature: loaded.temperature, detailRows: loaded.detailRows, prices: loaded.prices,
    images: loaded.images.map((i) => ({ mediaObjectId: i.mediaObjectId, altFa: i.altFa, altEn: i.altEn })), primaryMediaObjectId: loaded.primaryMediaObjectId,
  };
}

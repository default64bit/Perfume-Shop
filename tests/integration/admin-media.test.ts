// @vitest-environment node
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import type { DomainError } from "../../server/utils/domain-errors";
import { readMediaFile, resolveStagedMedia, uploadStagedImage, UPLOADS_PER_MINUTE } from "../../server/services/admin-media.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

const jpeg = (width = 120, height = 80) => sharp({ create: { width, height, channels: 3, background: "tomato" } }).jpeg().toBuffer();

dbSuite("admin media uploads", () => {
  const fx = useCatalogFixtures();
  let storage: MemoryStorage;
  let userId: string;
  const rejection = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as DomainError;
    }
    throw new Error("expected a rejection");
  };
  const deps = () => ({ db: fx.db, storage });
  const mediaRows = async () => await fx.q("SELECT * FROM media_objects");

  beforeEach(async () => {
    storage = new MemoryStorage();
    userId = await fx.user();
  });

  it("stores the processed image in the private bucket under a random staging key and registers it", async () => {
    const result = await uploadStagedImage(deps(), { userId }, { purpose: "brand", body: await jpeg() });
    const [row] = await mediaRows();
    expect(row).toMatchObject({ bucket: "private", purpose: "brand", uploaded_by_user_id: userId, mime_type: "image/jpeg", width: 120, height: 80 });
    expect(row!.object_key).toMatch(/^staging\/[0-9a-f-]{36}\.jpg$/);
    expect(storage.keys("private")).toEqual([row!.object_key]);
    expect(storage.keys("public")).toEqual([]);
    expect(result).toEqual({ id: row!.id, mimeType: "image/jpeg", byteSize: row!.byte_size, width: 120, height: 80, previewUrl: `/api/v1/admin/media/${row!.id}/file` });
    expect((await storage.get("private", row!.object_key as string)).byteLength).toBe(row!.byte_size);
  });

  it("registers nothing and stores nothing for an unsupported file", async () => {
    const error = await rejection(uploadStagedImage(deps(), { userId }, { purpose: "brand", body: Buffer.from("not an image") }));
    expect(error.data.code).toBe("unsupported_type");
    expect(await mediaRows()).toHaveLength(0);
    expect(storage.keys("private")).toEqual([]);
  });

  it("leaves no registry row when the object store fails", async () => {
    storage.failNextPut = true;
    await expect(uploadStagedImage(deps(), { userId }, { purpose: "brand", body: await jpeg() })).rejects.toThrow("storage unavailable");
    expect(await mediaRows()).toHaveLength(0);
  });

  it("limits each admin to 30 uploads a minute with 429 rate_limited and a retry hint", async () => {
    const body = await jpeg(16, 16);
    for (let i = 0; i < UPLOADS_PER_MINUTE; i += 1) await uploadStagedImage(deps(), { userId }, { purpose: "brand", body });
    const error = await rejection(uploadStagedImage(deps(), { userId }, { purpose: "brand", body }));
    expect([error.statusCode, error.data.code]).toEqual([429, "rate_limited"]);
    expect(error.data.retryAfter).toBeGreaterThan(0);
    const other = await fx.user();
    await expect(uploadStagedImage(deps(), { userId: other }, { purpose: "brand", body })).resolves.toBeDefined();
  });

  it("serves the stored bytes of a registered object, and 404 for an unknown one", async () => {
    const { id } = await uploadStagedImage(deps(), { userId }, { purpose: "brand", body: await jpeg() });
    const file = await readMediaFile(deps(), id);
    expect(file.mimeType).toBe("image/jpeg");
    expect((await sharp(file.buffer).metadata()).width).toBe(120);
    expect((await rejection(readMediaFile(deps(), "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"))).statusCode).toBe(404);
  });

  it("stores a blog upload in the private bucket with purpose='blog' and caps its longest side at 1600 px", async () => {
    const landscape = await uploadStagedImage(deps(), { userId }, { purpose: "blog", body: await jpeg(2400, 1200) });
    expect([landscape.width, landscape.height]).toEqual([1600, 800]);
    const portrait = await uploadStagedImage(deps(), { userId }, { purpose: "blog", body: await jpeg(1200, 2400) });
    expect([portrait.width, portrait.height]).toEqual([800, 1600]);
    const rows = await fx.q("SELECT bucket, purpose, width, height FROM media_objects ORDER BY created_at");
    expect(rows).toEqual([
      { bucket: "private", purpose: "blog", width: 1600, height: 800 },
      { bucket: "private", purpose: "blog", width: 800, height: 1600 },
    ]);
  });

  describe("resolving a staged object for an owner", () => {
    const upload = async (purpose: "brand" | "scent-note" | "product" | "blog" = "brand", by = userId) =>
      (await uploadStagedImage(deps(), { userId: by }, { purpose, body: await jpeg() })).id;
    const resolve = (id: string, over: Partial<Parameters<typeof resolveStagedMedia>[1]> = {}) =>
      resolveStagedMedia(fx.db, { mediaObjectId: id, purpose: "brand", actorUserId: userId, ...over });

    it("accepts the actor's own unattached staged upload of the right purpose", async () => {
      const id = await upload();
      await expect(resolve(id)).resolves.toMatchObject({ id, bucket: "private", attached: false });
    });

    it("refuses an unknown id, another admin's upload, a wrong purpose, and a pre-pipeline object (media_invalid, 422)", async () => {
      const mine = await upload();
      const other = await fx.user();
      const foreign = await upload("brand", other);
      const wrongPurpose = await upload("scent-note");
      const legacy = await fx.media("legacy/x.webp");
      for (const id of ["0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", foreign, wrongPurpose, legacy]) {
        const error = await rejection(resolve(id));
        expect([error.statusCode, error.data.code], id).toEqual([422, "media_invalid"]);
      }
      await expect(resolve(mine)).resolves.toBeDefined();
    });

    it("lets the owner keep an image that another admin uploaded when it re-saves it (the uploader only matters while staged)", async () => {
      const other = await fx.user();
      const id = await upload("brand", other);
      await fx.q("INSERT INTO brands (name_en, image_media_object_id, image_alt_fa, image_alt_en, search_text) VALUES ('Theirs', $1, 'a', 'a', 'theirs')", [id]);
      const [brand] = await fx.q("SELECT id FROM brands WHERE name_en = 'Theirs'");
      await expect(resolve(id, { owner: { kind: "brand", id: brand!.id as string } })).resolves.toMatchObject({ attached: true });
    });

    it("refuses an object that is already attached to another record", async () => {
      const id = await upload();
      await fx.q("INSERT INTO brands (name_en, image_media_object_id, image_alt_fa, image_alt_en, search_text) VALUES ('Taken', $1, 'a', 'a', 'taken')", [id]);
      expect((await rejection(resolve(id))).data.code).toBe("media_invalid");
      const [brand] = await fx.q("SELECT id FROM brands WHERE name_en = 'Taken'");
      await expect(resolve(id, { owner: { kind: "brand", id: brand!.id as string } })).resolves.toMatchObject({ attached: true });
    });

    it("resolves blog cover and inline images for the owning article and refuses reuse by another article", async () => {
      const other = await fx.user();
      const coverId = await upload("blog", other);
      const inlineId = await upload("blog", other);
      const stagedBrand = await upload("brand", userId);
      const [articleA] = await fx.q("INSERT INTO blog_articles (title_en, cover_media_object_id) VALUES ('Article A', $1) RETURNING id", [coverId]);
      const [articleB] = await fx.q("INSERT INTO blog_articles (title_en) VALUES ('Article B') RETURNING id");
      await fx.q("INSERT INTO blog_article_media (article_id, locale, media_object_id) VALUES ($1, 'fa', $2), ($1, 'en', $2)", [articleA!.id, inlineId]);

      // Wrong purpose while staged is refused.
      expect((await rejection(resolve(stagedBrand, { purpose: "blog", owner: { kind: "blog-article", id: articleA!.id as string } }))).data.code).toBe("media_invalid");
      // Same article may re-save both its cover and its inline image (even when uploaded by another admin).
      await expect(resolve(coverId, { purpose: "blog", owner: { kind: "blog-article", id: articleA!.id as string } })).resolves.toMatchObject({ id: coverId, attached: true });
      await expect(resolve(inlineId, { purpose: "blog", owner: { kind: "blog-article", id: articleA!.id as string } })).resolves.toMatchObject({ id: inlineId, attached: true });
      // Another article cannot steal either image.
      expect((await rejection(resolve(coverId, { purpose: "blog", owner: { kind: "blog-article", id: articleB!.id as string } }))).data.code).toBe("media_invalid");
      expect((await rejection(resolve(inlineId, { purpose: "blog", owner: { kind: "blog-article", id: articleB!.id as string } }))).data.code).toBe("media_invalid");
    });
  });
});

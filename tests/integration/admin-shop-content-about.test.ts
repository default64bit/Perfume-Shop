// @vitest-environment node
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { aboutSaveSchema } from "../../shared/schemas/admin-shop-content";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import { getAbout, getPublicAbout, saveAbout } from "../../server/services/admin-shop-content.service";
import { findUnreferencedMedia } from "../../server/repositories/media.repository";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

// Real-PostgreSQL contract for the About document of the Shop content admin API and the public read (shop-content
// spec "Bilingual About content"; admin-shop-content spec "About tab"; ADR-0028).
dbSuite("admin shop content: about", () => {
  const fx = useCatalogFixtures();
  const BASE = "https://media.test/perfume-public";
  let storage: MemoryStorage;
  const deps = () => ({ db: fx.db, storage, mediaBaseUrl: BASE });
  let adminId: string;
  const context = (actor = adminId) => ({ actorUserId: actor, correlationId: "req-1" });
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; fieldErrors?: Record<string, string[]>; current?: Record<string, unknown> } }) => error);
  const audit = () => fx.q("SELECT * FROM admin_audit_events WHERE entity_type = 'shop_about' ORDER BY created_at, id");
  const aboutRow = async () => (await fx.q("SELECT * FROM shop_about WHERE id = 1"))[0]!;
  const png = (width = 90, height = 120) => sharp({ create: { width, height, channels: 3, background: "navy" } }).png().toBuffer();
  const upload = async (by = adminId, purpose: "about" | "brand" = "about", size?: [number, number]) =>
    (await uploadStagedImage({ db: fx.db, storage }, { userId: by }, { purpose, body: await png(...(size ?? [])) })).id;

  const document = {
    excerptFa: "ما عطرهایی می‌سازیم که می‌مانند.",
    excerptEn: "We make fragrances that stay with you.",
    bodyHtmlFa: "<h2>داستان ما</h2><p>از سال ۱۳۹۰.</p>",
    bodyHtmlEn: "<h2>Our story</h2><p>Since 2011.</p>",
  };
  const highlight = (n: number) => ({ titleFa: `عنوان ${n}`, titleEn: `Title ${n}`, lineFa: `خط ${n}`, lineEn: `Line ${n}` });

  beforeEach(async () => {
    storage = new MemoryStorage();
    await fx.q("DELETE FROM shop_about_highlights");
    await fx.q(
      "UPDATE shop_about SET excerpt_fa = NULL, excerpt_en = NULL, body_html_fa = NULL, body_html_en = NULL, hero_image_media_object_id = NULL, hero_image_alt_fa = NULL, hero_image_alt_en = NULL, updated_by = NULL, updated_at = '2026-01-01T00:00:00Z' WHERE id = 1",
    );
    adminId = (await fx.q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ('+989129990022', now(), 'Sara', 'Nik') RETURNING id"))[0]!.id as string;
  });

  /** Saves through the same Zod schema the route uses, defaulting to the stored version and a complete document. */
  const save = async (fields: Record<string, unknown> = {}, expectedUpdatedAt?: string, actor = adminId) => {
    const body = aboutSaveSchema.parse({ ...document, expectedUpdatedAt: expectedUpdatedAt ?? (await getAbout(deps())).updatedAt, ...fields });
    return saveAbout(deps(), context(actor), body);
  };

  describe("reading before the first save", () => {
    it("is an empty, unpublished form for the admin and { published: false } for the public", async () => {
      expect(await getAbout(deps())).toMatchObject({ published: false, excerptFa: "", excerptEn: "", bodyHtmlFa: "", bodyHtmlEn: "", highlights: [], image: null, updatedByName: null });
      expect(await getPublicAbout(deps())).toEqual({ published: false });
    });
  });

  describe("the first save is the first publish", () => {
    it("stores both languages, reports the editor and publishes them on the public read", async () => {
      const saved = await save({ highlights: [highlight(1), highlight(2)] });
      expect(saved).toMatchObject({ published: true, ...document, updatedByName: "Sara Nik", image: null });
      expect(saved.highlights).toEqual([highlight(1), highlight(2)]);
      expect(await getAbout(deps())).toEqual(saved);

      expect(await getPublicAbout(deps())).toEqual({
        published: true,
        excerpt: { fa: document.excerptFa, en: document.excerptEn },
        bodyHtml: { fa: document.bodyHtmlFa, en: document.bodyHtmlEn },
        highlights: [
          { title: { fa: "عنوان 1", en: "Title 1" }, line: { fa: "خط 1", en: "Line 1" } },
          { title: { fa: "عنوان 2", en: "Title 2" }, line: { fa: "خط 2", en: "Line 2" } },
        ],
      });
    });

    it("omits absent fields from the public read: no highlights key and no hero key", async () => {
      await save();
      const publicAbout = await getPublicAbout(deps());
      expect(Object.keys(publicAbout).sort()).toEqual(["bodyHtml", "excerpt", "published"]);
    });

    it("writes one shop_about.update event marking the first publish, and a later save does not", async () => {
      await save();
      const [first] = await audit();
      expect(first).toMatchObject({ action: "shop_about.update", entity_type: "shop_about", entity_id: "1", actor_user_id: adminId });
      expect(first!.change_summary).toEqual({ changed: ["excerpt", "body"], firstPublish: true });
      await save({ excerptEn: "We make fragrances that stay with you, always." });
      const events = await audit();
      expect(events).toHaveLength(2);
      expect(events[1]!.change_summary).toEqual({ changed: ["excerpt"] });
    });
  });

  describe("the audit summary", () => {
    it("lists areas and counts only and never any text", async () => {
      await save({ highlights: [highlight(1)] });
      await save({ excerptFa: "متن تازهٔ معرفی که بلندتر است", bodyHtmlEn: "<p>Brand new body text SECRET</p>", highlights: [highlight(1), highlight(2), highlight(3)] });
      const events = await audit();
      expect(events[1]!.change_summary).toEqual({ changed: ["excerpt", "body", "highlights"], highlights: { count: 3 } });
      for (const event of events) {
        const text = JSON.stringify(event.change_summary);
        for (const secret of ["SECRET", "Brand new", "متن تازه", "Title", "عنوان", "Since 2011", "داستان"]) expect(text).not.toContain(secret);
      }
    });
  });

  describe("no change", () => {
    it("writes no event and leaves the version alone", async () => {
      const first = await save({ highlights: [highlight(1)] });
      const again = await save({ highlights: [highlight(1)] }, first.updatedAt);
      expect(again.updatedAt).toBe(first.updatedAt);
      expect(await audit()).toHaveLength(1);
    });
  });

  describe("highlights", () => {
    it("replaces the whole set as sent, including reorder and removal, and 0 clears them", async () => {
      await save({ highlights: [highlight(1), highlight(2), highlight(3)] });
      const reordered = await save({ highlights: [highlight(3), highlight(1)] });
      expect(reordered.highlights).toEqual([highlight(3), highlight(1)]);
      expect((await fx.q("SELECT position FROM shop_about_highlights ORDER BY position")).map((r) => r.position)).toEqual([1, 2]);
      expect((await save({ highlights: [] })).highlights).toEqual([]);
      expect(await fx.q("SELECT 1 FROM shop_about_highlights")).toHaveLength(0);
    });

    it("keeps the database a backstop: a fourth row, an empty text or an over-long text is refused", async () => {
      const insert = (position: number, title = "t", line = "l") =>
        fx.q("INSERT INTO shop_about_highlights (position, title_fa, title_en, line_fa, line_en) VALUES ($1, $2, 't', $3, 'l')", [position, title, line]);
      await expect(insert(4)).rejects.toThrow();
      await expect(insert(1, "  ")).rejects.toThrow();
      await expect(insert(1, "x".repeat(41))).rejects.toThrow();
      await expect(insert(1, "t", "x".repeat(121))).rejects.toThrow();
      await insert(1, "x".repeat(40), "y".repeat(120));
      await expect(insert(1)).rejects.toThrow();
    });
  });

  describe("sanitizing the bodies", () => {
    it("rejects a body the sanitizer changed with 422 unsupported_content, and the stored About stays", async () => {
      const before = await save();
      for (const bad of ["<p>x</p><script>alert(1)</script>", '<p><a href="/relative">x</a></p>', '<p><a href="javascript:alert(1)">x</a></p>', "<h1>Title</h1>", "<p><strong>b</strong></p>", '<p><img src="x"></p>']) {
        const error = await failure(save({ bodyHtmlEn: bad }, before.updatedAt));
        expect([error?.statusCode, error?.data.code, error?.data.fieldErrors]).toEqual([422, "unsupported_content", { bodyHtmlEn: ["unsupported_content"] }]);
      }
      const both = await failure(save({ bodyHtmlFa: "<script>x</script>", bodyHtmlEn: "<h1>x</h1>" }, before.updatedAt));
      expect(Object.keys(both!.data.fieldErrors!).sort()).toEqual(["bodyHtmlEn", "bodyHtmlFa"]);
      expect(await getAbout(deps())).toEqual(before);
      expect(await audit()).toHaveLength(1);
    });

    it("stores the sanitized form of ordinary editor output: the fixed rel is added to links", async () => {
      const saved = await save({ bodyHtmlEn: '<p>See <a href="https://example.com/a?b=1&amp;c=2">our page</a> and <a href="mailto:hi@shop.example">mail us</a></p>' });
      expect(saved.bodyHtmlEn).toBe(
        '<p>See <a href="https://example.com/a?b=1&amp;c=2" rel="noopener noreferrer">our page</a> and <a href="mailto:hi@shop.example" rel="noopener noreferrer">mail us</a></p>',
      );
    });

    it("refuses a body with nothing to read and one longer than 20,000 stored characters, as field errors", async () => {
      const empty = await failure(save({ bodyHtmlFa: "<p></p>" }));
      expect([empty?.statusCode, empty?.data.code, empty?.data.fieldErrors]).toEqual([400, "validation_failed", { bodyHtmlFa: ["required"] }]);
      const atLimit = "<p>" + "a".repeat(20_000 - "<p></p>".length) + "</p>";
      expect(atLimit).toHaveLength(20_000);
      expect((await save({ bodyHtmlEn: atLimit })).bodyHtmlEn).toHaveLength(20_000);
      const over = await failure(save({ bodyHtmlEn: "<p>" + "a".repeat(20_000 - "<p></p>".length + 1) + "</p>" }));
      expect([over?.statusCode, over?.data.fieldErrors]).toEqual([400, { bodyHtmlEn: ["too_long"] }]);
    });
  });

  describe("stale saves", () => {
    it("answers 409 stale_content with the current document, keeps what the other admin saved and writes nothing", async () => {
      const loaded = await getAbout(deps());
      const other = await save({ excerptEn: "The other admin's introduction text." }, loaded.updatedAt);
      const error = await failure(save({ excerptEn: "Mine, saved too late, but long enough." }, loaded.updatedAt));
      expect([error?.statusCode, error?.data.code]).toEqual([409, "stale_content"]);
      expect(error?.data.current).toMatchObject({ excerptEn: "The other admin's introduction text.", updatedAt: other.updatedAt });
      expect((await getAbout(deps())).excerptEn).toBe("The other admin's introduction text.");
      expect(await audit()).toHaveLength(1);
    });

    it("lets exactly one of two parallel saves of the same version win", async () => {
      const loaded = await getAbout(deps());
      const results = await Promise.all([save({ excerptEn: "Parallel save number one is long." }, loaded.updatedAt), save({ excerptEn: "Parallel save number two is long." }, loaded.updatedAt)].map((p) => p.then(() => "ok", (e: { data: { code: string } }) => e.data.code)));
      expect(results.sort()).toEqual(["ok", "stale_content"]);
      expect(await audit()).toHaveLength(1);
    });
  });

  describe("all or nothing", () => {
    it("rolls back the text and the highlights when the hero is invalid", async () => {
      const first = await save({ highlights: [highlight(1)] });
      const someoneElse = await fx.user();
      for (const imageMediaObjectId of [await upload(someoneElse), await upload(adminId, "brand"), "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"]) {
        const error = await failure(save({ excerptEn: "A changed introduction text here.", highlights: [highlight(2), highlight(3)], imageMediaObjectId, imageAltFa: "الف", imageAltEn: "A" }, first.updatedAt));
        expect([error?.statusCode, error?.data.code]).toEqual([422, "media_invalid"]);
      }
      expect(await getAbout(deps())).toEqual(first);
      expect(await audit()).toHaveLength(1);
    });
  });

  describe("the hero image", () => {
    const alts = { imageAltFa: "عکس", imageAltEn: "Photo" };

    it("attaches a staged about upload: promoted to the public bucket, shown with its url, size and both alts", async () => {
      const id = await upload();
      const stagingKey = (await fx.q("SELECT object_key FROM media_objects WHERE id = $1", [id]))[0]!.object_key as string;
      const saved = await save({ imageMediaObjectId: id, ...alts });
      const media = (await fx.q("SELECT * FROM media_objects WHERE id = $1", [id]))[0]!;
      expect(media.bucket).toBe("public");
      expect(storage.has("public", media.object_key as string)).toBe(true);
      expect(storage.has("private", stagingKey)).toBe(false);
      expect(saved.image).toEqual({ mediaObjectId: id, url: `${BASE}/${media.object_key}`, width: 90, height: 120, altFa: "عکس", altEn: "Photo" });
      expect((await getPublicAbout(deps())).hero).toEqual({ url: `${BASE}/${media.object_key}`, width: 90, height: 120, alt: { fa: "عکس", en: "Photo" } });
      expect((await audit())[0]!.change_summary).toMatchObject({ hero: "set" });
    });

    it("processes an about upload to at most 1200 px on the longest side, where other purposes keep 2400", async () => {
      const about = await upload(adminId, "about", [2000, 1500]);
      const brand = await upload(adminId, "brand", [2000, 1500]);
      const size = async (id: string) => (await fx.q("SELECT width, height FROM media_objects WHERE id = $1", [id]))[0]!;
      expect(await size(about)).toEqual({ width: 1200, height: 900 });
      expect(await size(brand)).toEqual({ width: 2000, height: 1500 });
    });

    it("leaves the image alone when the field is omitted, and removes it with null along with both alts", async () => {
      const id = await upload();
      await save({ imageMediaObjectId: id, ...alts });
      const kept = await save({ excerptEn: "A changed introduction text here." });
      expect(kept.image?.mediaObjectId).toBe(id);
      const removed = await save({ excerptEn: "A changed introduction text here.", imageMediaObjectId: null });
      expect(removed.image).toBeNull();
      expect(await aboutRow()).toMatchObject({ hero_image_media_object_id: null, hero_image_alt_fa: null, hero_image_alt_en: null });
      expect((await audit()).at(-1)!.change_summary).toEqual({ changed: ["hero"], hero: "removed" });
      expect(await getPublicAbout(deps())).not.toHaveProperty("hero");
    });

    it("re-saving the attached image (same id) is accepted and a changed alt is the only change", async () => {
      const id = await upload();
      await save({ imageMediaObjectId: id, ...alts });
      const resaved = await save({ imageMediaObjectId: id, ...alts });
      expect(resaved.image?.mediaObjectId).toBe(id);
      await save({ imageMediaObjectId: id, imageAltFa: "عکس تازه", imageAltEn: "Photo" });
      expect((await audit()).at(-1)!.change_summary).toEqual({ changed: ["hero"], hero: "alt_changed" });
      expect(await audit()).toHaveLength(2);
    });

    it("replaces the image and leaves the old one for the media cleanup job", async () => {
      const first = await upload();
      await save({ imageMediaObjectId: first, ...alts });
      const second = await upload();
      await save({ imageMediaObjectId: second, ...alts });
      expect((await audit()).at(-1)!.change_summary).toMatchObject({ hero: "replaced" });
      await fx.q("UPDATE media_objects SET created_at = now() - interval '2 days'");
      const orphans = (await findUnreferencedMedia(fx.db, { olderThan: new Date(), limit: 10 })).map((media) => media.id);
      expect(orphans).toEqual([first]);
    });

    it("cannot delete an attached hero image: the reference restricts", async () => {
      const id = await upload();
      await save({ imageMediaObjectId: id, ...alts });
      await expect(fx.q("DELETE FROM media_objects WHERE id = $1", [id])).rejects.toThrow();
    });

    it("keeps the database a backstop: an image without both alt texts is refused", async () => {
      const id = await upload();
      await expect(fx.q("UPDATE shop_about SET hero_image_media_object_id = $1, hero_image_alt_fa = 'x' WHERE id = 1", [id])).rejects.toThrow();
    });
  });
});

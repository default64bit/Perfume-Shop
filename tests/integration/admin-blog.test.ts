// @vitest-environment node
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createApp, createRouter, defineEventHandler as h3DefineEventHandler, setResponseHeader, setResponseStatus, toNodeListener } from "h3";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../server/error-handler";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import type { ResolvedSession } from "../../server/services/session.service";
import { registerBlogPageCacheEvictor } from "../../server/utils/blog-page-cache-eviction";
import type { PermissionKey } from "../../shared/constants/permissions";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

let activeSession: ResolvedSession | null = null;
let activeDb: ReturnType<typeof useCatalogFixtures>["db"];
let activeStorage: MemoryStorage;

vi.mock("../../server/utils/auth-session", () => ({
  resolveAuthSession: async () => activeSession,
}));
vi.mock("../../server/utils/db", () => ({
  useDb: () => activeDb,
}));
vi.mock("../../server/utils/object-storage", () => ({
  useObjectStorage: () => activeStorage,
}));
vi.mock("../../server/utils/admin-handlers", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../server/utils/admin-handlers")>();
  return {
    ...original,
    imageOwnerDeps: () => ({ db: activeDb, storage: activeStorage, mediaBaseUrl: MEDIA_BASE }),
  };
});

vi.stubGlobal("defineEventHandler", h3DefineEventHandler);
vi.stubGlobal("setResponseStatus", setResponseStatus);
vi.stubGlobal("setResponseHeader", setResponseHeader);
vi.stubGlobal("useDb", () => activeDb);
vi.stubGlobal("useRuntimeConfig", () => ({ public: { mediaBaseUrl: MEDIA_BASE } }));

const categoriesGet = (await import("../../server/api/v1/admin/blog/categories/index.get")).default;
const categoriesPost = (await import("../../server/api/v1/admin/blog/categories/index.post")).default;
const categoryPatch = (await import("../../server/api/v1/admin/blog/categories/[id].patch")).default;
const categoryDelete = (await import("../../server/api/v1/admin/blog/categories/[id].delete")).default;
const articlesGet = (await import("../../server/api/v1/admin/blog/articles/index.get")).default;
const articlesPost = (await import("../../server/api/v1/admin/blog/articles/index.post")).default;
const articleGet = (await import("../../server/api/v1/admin/blog/articles/[id].get")).default;
const articlePatch = (await import("../../server/api/v1/admin/blog/articles/[id].patch")).default;
const articleDelete = (await import("../../server/api/v1/admin/blog/articles/[id].delete")).default;
const articlePublish = (await import("../../server/api/v1/admin/blog/articles/[id]/publish.post")).default;
const articleUnpublish = (await import("../../server/api/v1/admin/blog/articles/[id]/unpublish.post")).default;
const perfumesGet = (await import("../../server/api/v1/admin/blog/perfumes.get")).default;

const jpeg = () => sharp({ create: { width: 800, height: 600, channels: 3, background: "teal" } }).jpeg().toBuffer();

const docWithText = (text: string, extras: unknown[] = []) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }, ...extras],
});

describe("nuxt.config.ts blog xssValidator rule", () => {
  it("disables nuxt-security xssValidator specifically for /api/v1/admin/blog/**", () => {
    const configSource = readFileSync(join(__dirname, "../../nuxt.config.ts"), "utf8");
    expect(configSource).toMatch(/["']\/api\/v1\/admin\/blog\/\*\*["']\s*:\s*\{\s*security:\s*\{\s*xssValidator:\s*false\s*\}\s*\}/);
  });
});

dbSuite("admin blog API routes, service, repository, media promotion & audit", () => {
  const fx = useCatalogFixtures();
  let adminId: string;
  let baseUrl: string;
  let server: ReturnType<typeof createServer>;
  let cacheEvictions = 0;
  let unregisterEvictor: () => void;

  const adminSession = (permissions: PermissionKey[], userId = adminId): ResolvedSession => ({
    sessionId: "sess-blog",
    userId,
    isAdmin: true,
    isSuper: false,
    permissions,
    givenName: "Sara",
    familyName: "Ahmadi",
  });

  const api = (path: string, init: { method?: string; body?: unknown } = {}) =>
    fetch(`${baseUrl}/api/v1/admin/blog${path}`, {
      method: init.method ?? "GET",
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

  const uploadBlogImage = async (userId = adminId) =>
    (await uploadStagedImage({ db: fx.db, storage: activeStorage }, { userId }, { purpose: "blog", body: await jpeg() })).id;

  beforeAll(async () => {
    const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
    const router = createRouter();
    router.get("/api/v1/admin/blog/categories", categoriesGet);
    router.post("/api/v1/admin/blog/categories", categoriesPost);
    router.patch("/api/v1/admin/blog/categories/:id", categoryPatch);
    router.delete("/api/v1/admin/blog/categories/:id", categoryDelete);
    router.get("/api/v1/admin/blog/articles", articlesGet);
    router.post("/api/v1/admin/blog/articles", articlesPost);
    router.get("/api/v1/admin/blog/articles/:id", articleGet);
    router.patch("/api/v1/admin/blog/articles/:id", articlePatch);
    router.delete("/api/v1/admin/blog/articles/:id", articleDelete);
    router.post("/api/v1/admin/blog/articles/:id/publish", articlePublish);
    router.post("/api/v1/admin/blog/articles/:id/unpublish", articleUnpublish);
    router.get("/api/v1/admin/blog/perfumes", perfumesGet);
    app.use(router);
    server = createServer(toNodeListener(app));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    unregisterEvictor = registerBlogPageCacheEvictor(() => {
      cacheEvictions += 1;
    });
  });

  afterAll(async () => {
    unregisterEvictor?.();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  });

  beforeEach(async () => {
    activeDb = fx.db;
    activeStorage = new MemoryStorage();
    adminId = await fx.user();
    activeSession = adminSession(["manage-blog"]);
    cacheEvictions = 0;
  });

  it("enforces manage-blog (401 guest, 403 lacking manage-blog) and lets the Perfume picker work without view-products", async () => {
    const brandId = await fx.brand("Peyda", "پیدا");
    const sizeId = await fx.size(50, true);
    const perfume = await fx.perfume({ brandId, nameEn: "Royal Oud", nameFa: "عود رویال", prices: [[sizeId, 950_000]] });

    // Guest -> 401
    activeSession = null;
    expect((await api("/articles")).status).toBe(401);
    expect((await api("/perfumes?q=oud")).status).toBe(401);

    // Admin with manage-shop-content (not manage-blog) -> 403
    activeSession = adminSession(["manage-shop-content"]);
    expect((await api("/articles")).status).toBe(403);
    expect((await api("/categories")).status).toBe(403);
    expect((await api("/perfumes?q=oud")).status).toBe(403);

    // Admin with ONLY manage-blog (no view-products) -> 200 on picker
    activeSession = adminSession(["manage-blog"]);
    const pickerRes = await api("/perfumes?q=oud");
    expect(pickerRes.status).toBe(200);
    const picker = await pickerRes.json();
    expect(picker.items).toEqual([
      expect.objectContaining({
        id: perfume.id,
        nameEn: "Royal Oud",
        brandName: { fa: "پیدا", en: "Peyda" },
        status: "published",
        availability: "available",
        fromPriceToman: 950_000,
      }),
    ]);
  });

  it("supports category CRUD, duplicate checks, slug rename + self-reclaim 301 history, and 409 in_use delete protection", async () => {
    // Create
    const createRes = await api("/categories", {
      method: "POST",
      body: { nameFa: "راهنمای خرید", nameEn: "Buying Guides", slug: "buying-guides" },
    });
    expect(createRes.status).toBe(201);
    const cat = await createRes.json();
    expect(cat).toMatchObject({ nameFa: "راهنمای خرید", nameEn: "Buying Guides", slug: "buying-guides", articleCount: 0 });
    expect(cacheEvictions).toBe(1);

    // Duplicate nameEn (case-insensitive) and duplicate slug
    const dupName = await api("/categories", { method: "POST", body: { nameFa: "دیگر", nameEn: "  buying guides ", slug: "other-slug" } });
    expect(dupName.status).toBe(409);
    expect((await dupName.json()).data.code).toBe("duplicate_name");

    const dupSlug = await api("/categories", { method: "POST", body: { nameFa: "دیگر", nameEn: "Other", slug: "buying-guides" } });
    expect(dupSlug.status).toBe(409);
    expect((await dupSlug.json()).data.code).toBe("duplicate_slug");

    // Rename slug -> preserves old slug as non-current for 301 redirect
    const renameRes = await api(`/categories/${cat.id}`, {
      method: "PATCH",
      body: { nameFa: "راهنمای خرید عطر", nameEn: "Perfume Guides", slug: "perfume-guides" },
    });
    expect(renameRes.status).toBe(200);
    expect((await renameRes.json()).slug).toBe("perfume-guides");
    expect(await fx.q("SELECT slug, is_current FROM blog_category_slugs WHERE category_id = $1 ORDER BY slug", [cat.id])).toEqual([
      { slug: "buying-guides", is_current: false },
      { slug: "perfume-guides", is_current: true },
    ]);

    // Self-reclaim flips old slug back to current
    const reclaimRes = await api(`/categories/${cat.id}`, {
      method: "PATCH",
      body: { nameFa: "راهنمای خرید عطر", nameEn: "Perfume Guides", slug: "buying-guides" },
    });
    expect(reclaimRes.status).toBe(200);
    expect((await reclaimRes.json()).slug).toBe("buying-guides");

    // Reference by a draft article -> DELETE blocked with 409 in_use
    const draftRes = await api("/articles", {
      method: "POST",
      body: { titleEn: "Draft In Category", categoryId: cat.id },
    });
    expect(draftRes.status).toBe(201);
    const draft = await draftRes.json();

    const blockedDelete = await api(`/categories/${cat.id}`, { method: "DELETE" });
    expect(blockedDelete.status).toBe(409);
    expect((await blockedDelete.json()).data).toMatchObject({ code: "in_use", articleCount: 1 });

    // Remove article -> DELETE succeeds (204) and writes blog_category.delete audit
    expect((await api(`/articles/${draft.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await api(`/categories/${cat.id}`, { method: "DELETE" })).status).toBe(204);

    const audits = await fx.q("SELECT action, entity_type, change_summary FROM admin_audit_events WHERE entity_type = 'blog_category' ORDER BY created_at");
    expect(audits.map((a) => a.action)).toEqual(["blog_category.create", "blog_category.update", "blog_category.update", "blog_category.delete"]);
  });

  it("handles full article lifecycle, benign </> text, 422 unsupported_content, 409 stale_content, per-locale media promotion (incl. draft-sibling reuse), and metadata-only audits", async () => {
    const cat = await (
      await api("/categories", { method: "POST", body: { nameFa: "آموزش", nameEn: "Education", slug: "education" } })
    ).json();
    const coverId = await uploadBlogImage();
    const faInlineId = await uploadBlogImage();
    const enInlineId = await uploadBlogImage();
    const sharedSiblingMediaId = await uploadBlogImage();
    const brandId = await fx.brand("Peyda");
    const perfume = await fx.perfume({ brandId });

    // 422 unsupported_content on disallowed node / unsafe link
    const badRes = await api("/articles", {
      method: "POST",
      body: { titleEn: "XSS Test", bodyEn: { type: "doc", content: [{ type: "script", text: "alert(1)" }] } },
    });
    expect(badRes.status).toBe(422);
    expect((await badRes.json()).data.code).toBe("unsupported_content");

    // 422 media_invalid when attaching a non-blog image
    const wrongPurposeId = (await uploadStagedImage({ db: fx.db, storage: activeStorage }, { userId: adminId }, { purpose: "brand", body: await jpeg() })).id;
    const badMediaRes = await api("/articles", {
      method: "POST",
      body: { titleEn: "Bad Media", coverMediaObjectId: wrongPurposeId },
    });
    expect(badMediaRes.status).toBe(422);
    expect((await badMediaRes.json()).data.code).toBe("media_invalid");

    // Create draft with benign < / > text, cover, fa inline, en inline (including sharedSiblingMediaId in draft en)
    const createRes = await api("/articles", {
      method: "POST",
      body: {
        slug: "winter-guide",
        categoryId: cat.id,
        coverMediaObjectId: coverId,
        titleFa: "راهنمای عطر زمستانی",
        shortDescriptionFa: "توضیح کوتاه فارسی بیش از بیست کاراکتر برای راهنمای عطر زمستانی.",
        coverAltFa: "کاور عطر زمستانی",
        bodyFa: docWithText("غلظت ادوپرفیوم ۱۵ < ۲۰ درصد است و ماندگاری بالایی دارد.", [
          { type: "articleImage", attrs: { mediaObjectId: faInlineId, alt: "بطری زمستانی" } },
          { type: "perfumeCard", attrs: { perfumeId: perfume.id } },
        ]),
        titleEn: "Winter Perfume Guide",
        shortDescriptionEn: "Too short",
        coverAltEn: "Winter cover",
        bodyEn: docWithText("Draft English prose with 50 < 100 ml comparison.", [
          { type: "articleImage", attrs: { mediaObjectId: enInlineId, alt: "English only inline" } },
          { type: "articleImage", attrs: { mediaObjectId: sharedSiblingMediaId, alt: "Shared sibling draft image" } },
        ]),
      },
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.statusFa).toBe("draft");
    expect(created.statusEn).toBe("draft");
    // All media stay private while both locales are draft.
    const bucketOf = async (id: string) => (await fx.q("SELECT bucket FROM media_objects WHERE id = $1", [id]))[0]!.bucket;
    expect(await bucketOf(coverId)).toBe("private");
    expect(await bucketOf(faInlineId)).toBe("private");
    expect(await bucketOf(enInlineId)).toBe("private");
    expect(await bucketOf(sharedSiblingMediaId)).toBe("private");

    // Publishing English fails with 422 incomplete_article (shortDescriptionEn < 20 chars)
    const incompleteEn = await api(`/articles/${created.id}/publish`, {
      method: "POST",
      body: { locale: "en", updatedAt: created.updatedAt },
    });
    expect(incompleteEn.status).toBe(422);
    expect((await incompleteEn.json()).data).toMatchObject({ code: "incomplete_article", missing: ["shortDescription"] });

    // Publish Persian independently -> promotes cover + faInlineId, leaves enInlineId & sharedSiblingMediaId private!
    const pubFaRes = await api(`/articles/${created.id}/publish`, {
      method: "POST",
      body: { locale: "fa", updatedAt: created.updatedAt },
    });
    expect(pubFaRes.status).toBe(200);
    const pubFa = await pubFaRes.json();
    expect(pubFa.statusFa).toBe("published");
    expect(pubFa.statusEn).toBe("draft");
    expect(pubFa.everPublished).toBe(true);
    expect(pubFa.publishedAtFa).toBeTruthy();
    expect(pubFa.contentUpdatedAtFa).toBe(pubFa.publishedAtFa);
    expect(await bucketOf(coverId)).toBe("public");
    expect(await bucketOf(faInlineId)).toBe("public");
    expect(await bucketOf(enInlineId)).toBe("private");
    expect(await bucketOf(sharedSiblingMediaId)).toBe("private");

    // 409 stale_content when sending the older updatedAt
    const staleRes = await api(`/articles/${created.id}`, {
      method: "PATCH",
      body: { titleFa: "Stale attempt", updatedAt: created.updatedAt },
    });
    expect(staleRes.status).toBe(409);
    expect((await staleRes.json()).data.code).toBe("stale_content");

    // Draft-sibling reuse: add `sharedSiblingMediaId` (already attached to draft `en`!) into already-published `fa`
    // AND rename slug to verify historical 301 preservation.
    const updateRes = await api(`/articles/${created.id}`, {
      method: "PATCH",
      body: {
        slug: "winter-perfume-guide",
        categoryId: cat.id,
        coverMediaObjectId: coverId,
        titleFa: "راهنمای کامل عطر زمستانی",
        shortDescriptionFa: "توضیح کوتاه فارسی بیش از بیست کاراکتر برای راهنمای عطر زمستانی.",
        coverAltFa: "کاور عطر زمستانی",
        bodyFa: docWithText("متن به‌روزرسانی شده فارسی.", [
          { type: "articleImage", attrs: { mediaObjectId: faInlineId, alt: "بطری زمستانی" } },
          { type: "articleImage", attrs: { mediaObjectId: sharedSiblingMediaId, alt: "تصویر مشترک" } },
        ]),
        titleEn: "Winter Perfume Guide",
        shortDescriptionEn: "Too short",
        coverAltEn: "Winter cover",
        bodyEn: docWithText("Draft English prose.", [
          { type: "articleImage", attrs: { mediaObjectId: enInlineId, alt: "English only inline" } },
          { type: "articleImage", attrs: { mediaObjectId: sharedSiblingMediaId, alt: "Shared sibling draft image" } },
        ]),
        updatedAt: pubFa.updatedAt,
      },
    });
    expect(updateRes.status).toBe(200);
    const updated = await updateRes.json();
    // `sharedSiblingMediaId` was ALREADY attached (to draft `en`), yet MUST be promoted because `bucket === 'private'`!
    expect(await bucketOf(sharedSiblingMediaId)).toBe("public");
    // `enInlineId` is still only in draft `en`, so it stays private.
    expect(await bucketOf(enInlineId)).toBe("private");
    // `publishedAtFa` stays immutable; `historicalSlugs` keeps `winter-guide`.
    expect(updated.publishedAtFa).toBe(pubFa.publishedAtFa);
    expect(updated.historicalSlugs).toEqual(["winter-guide"]);

    // Unpublish Persian -> statusFa returns to draft, promoted media never demotes.
    const unpubRes = await api(`/articles/${created.id}/unpublish`, {
      method: "POST",
      body: { locale: "fa", updatedAt: updated.updatedAt },
    });
    expect(unpubRes.status).toBe(200);
    const unpub = await unpubRes.json();
    expect(unpub.statusFa).toBe("draft");
    expect(await bucketOf(coverId)).toBe("public");

    // Hard delete article -> 204, frees slugs and cascades media/perfume refs
    expect((await api(`/articles/${created.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await api(`/articles/${created.id}`)).status).toBe(404);
    expect(await fx.q("SELECT 1 FROM article_slugs WHERE article_id = $1", [created.id])).toEqual([]);

    // Audit rows: metadata-only — NEVER contain body prose or short descriptions!
    const articleAudits = await fx.q(
      "SELECT action, change_summary FROM admin_audit_events WHERE entity_type = 'blog_article' ORDER BY created_at",
    );
    expect(articleAudits.map((a) => a.action)).toEqual([
      "blog_article.create",
      "blog_article.publish",
      "blog_article.update",
      "blog_article.unpublish",
      "blog_article.delete",
    ]);
    const serializedSummaries = JSON.stringify(articleAudits.map((a) => a.change_summary));
    expect(serializedSummaries).not.toContain("غلظت ادوپرفیوم");
    expect(serializedSummaries).not.toContain("توضیح کوتاه فارسی");
    expect(serializedSummaries).not.toContain("Draft English prose");
    expect(articleAudits[4]!.change_summary).toEqual({ slug: "winter-perfume-guide", wasPublishedLocales: [] });
  });
});

// @vitest-environment node
import sharp from "sharp";
import { expect, it } from "vitest";
import { PERMISSION_KEYS } from "../../shared/constants/permissions";
import { getPrerequisiteStatus } from "../../server/services/admin-prerequisites.service";
import { createBrand } from "../../server/services/admin-brands.service";
import { createBottleSize, disableBottleSize, enableBottleSize, getBottleSizePricePanel, saveBottleSizePrices } from "../../server/services/admin-bottle-sizes.service";
import { perfumeCards } from "../../server/services/perfume-cards";
import { occasionService, scentNoteService } from "../../server/services/admin-taxonomy.service";
import { createProduct, getProductDocument, listAdminProducts, publishProduct, updateProduct } from "../../server/services/admin-products.service";
import { buildSearchSuggestions } from "../../server/services/search-suggestions.service";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import type { AdminActor } from "../../server/services/authorization";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

const BASE = "https://media.test/perfume-public";

// The acceptance walkthrough of the admin catalog slice, from an empty database: the setup checklist,
// then a brand, a scent note and an occasion, then a perfume that is created, priced, given an image and
// published, which then appears in the Products list; the storefront shows it only after publication.
// Then a new bottle size is staged, priced across the published perfumes in the price panel, enabled, seen
// by the product form and the storefront, and disabled again.
dbSuite("fresh-database walkthrough (admin catalog slice)", () => {
  const fx = useCatalogFixtures();

  it("takes an empty catalog to a published perfume the storefront can find", async () => {
    const userId = await fx.user();
    const storage = new MemoryStorage();
    const actor: AdminActor = { userId, permissions: [...PERMISSION_KEYS], isSuper: false, has: () => true };
    const ctx = { actorUserId: userId };
    const deps = { db: fx.db, storage, mediaBaseUrl: BASE };

    // 1. Empty database: the Products list is empty and the checklist has everything left to do.
    expect((await listAdminProducts(deps, { page: 1 })).total).toBe(0);
    const empty = await getPrerequisiteStatus(deps, "products");
    expect(empty.items).toEqual([
      { key: "brand", met: false },
      { key: "scent-note", met: false },
      { key: "occasion", met: false },
      { key: "bottle-size", met: false },
    ]);

    // 2. The admin creates a brand, a scent note and an occasion (the checklist dialogs); each ticks its item.
    const brand = await createBrand(deps, ctx, { nameEn: "Walkthrough House", nameFa: "خانه آزمون" });
    const note = await scentNoteService.create(deps, ctx, { nameEn: "Walkthrough Saffron", nameFa: "زعفران آزمون" });
    const occasion = await occasionService.create(deps, ctx, { nameEn: "Walkthrough Evening", nameFa: "شب آزمون" });
    const size = await fx.size(50, true); // the migrated database has none; the seed that creates the five global sizes is not run here
    expect((await getPrerequisiteStatus(deps, "products")).items.every((item) => item.met)).toBe(true);

    // 3. A draft is created with a name only: it is listed, but the storefront does not show it.
    const draft = await createProduct(deps, actor, ctx, { nameEn: "Walkthrough Oud", noteIds: [], occasionIds: [], detailRows: [], prices: {}, images: [] });
    expect(draft).toMatchObject({ status: "draft", slug: "walkthrough-oud" });
    expect(draft.readiness.ready).toBe(false);
    expect((await listAdminProducts(deps, { page: 1 })).items.map((item) => [item.name.en, item.status])).toEqual([["Walkthrough Oud", "draft"]]);
    const storefront = () => buildSearchSuggestions({ db: fx.db, q: "walkthrough oud", mediaBaseUrl: BASE });
    expect((await storefront()).perfumes).toEqual([]);

    // 4. The admin completes it: names, description, classification, price and an image.
    const upload = await uploadStagedImage(deps, { userId }, { purpose: "product", body: await sharp({ create: { width: 60, height: 40, channels: 3, background: "purple" } }).png().toBuffer() });
    const completed = await updateProduct(deps, actor, ctx, draft.id, {
      nameFa: "عود آزمون",
      nameEn: "Walkthrough Oud",
      descriptionFa: "توضیح",
      descriptionEn: "About",
      slug: draft.slug,
      brandId: brand.id,
      noteIds: [note.id],
      occasionIds: [occasion.id],
      gender: "both",
      temperature: "warm",
      detailRows: [],
      prices: { [size]: 2_500_000 },
      images: [{ mediaObjectId: upload.id, altFa: "بطری", altEn: "Bottle" }],
      expectedUpdatedAt: draft.updatedAt,
    });
    expect(completed.readiness).toMatchObject({ ready: true, missing: [] });
    expect((await storefront()).perfumes).toEqual([]); // still a draft

    // 5. Publish: the list shows it as published and the storefront now finds it, with its public image.
    const published = await publishProduct(deps, actor, ctx, draft.id, { expectedUpdatedAt: completed.updatedAt });
    expect(published.status).toBe("published");
    expect((await listAdminProducts(deps, { page: 1 })).items[0]).toMatchObject({ status: "published", brand: { nameEn: "Walkthrough House" }, primaryImage: { url: expect.stringContaining(`${BASE}/images/`) } });
    const visible = await storefront();
    expect(visible.perfumes.map((card) => card.id)).toEqual([draft.id]);
    expect(JSON.stringify(visible)).not.toContain("staging/");

    // 6. A new bottle size: staged disabled, it cannot be enabled while the published perfume lacks its price.
    const cardPrice = async () => (await perfumeCards(fx.db, [draft.id], BASE))[0]?.fromPriceToman;
    expect(await cardPrice()).toBe(2_500_000);
    const staged = await createBottleSize(deps, ctx, { sizeMl: 15 });
    expect(staged).toMatchObject({ enabled: false, coverage: { publishedTotal: 1, publishedPriced: 0 } });
    expect((await getPrerequisiteStatus(deps, "products")).items.at(-1)).toEqual({ key: "bottle-size", met: true }); // the 50 ml size is enabled
    await expect(enableBottleSize(deps, ctx, staged.id)).rejects.toMatchObject({ statusCode: 422, data: { code: "prices_incomplete", missingCount: 1 } });
    expect((await getProductDocument(deps, actor, draft.id)).enabledSizes.map((enabled) => enabled.sizeMl)).toEqual([50]);

    // 7. The price panel lists the perfume; saving its price lets the size be enabled.
    const panel = await getBottleSizePricePanel(deps, staged.id, { scope: "missing", page: 1 });
    expect(panel.items.map((item) => [item.perfumeId, item.priceToman])).toEqual([[draft.id, null]]);
    expect(await saveBottleSizePrices(deps, ctx, staged.id, { prices: { [draft.id]: 1_800_000 } })).toEqual({ updated: 1 });
    expect((await getBottleSizePricePanel(deps, staged.id, { scope: "missing", page: 1 })).items).toEqual([]);
    expect(await enableBottleSize(deps, ctx, staged.id)).toMatchObject({ enabled: true });

    // 8. The product form now offers the size with its stored price, and the storefront's "From" price follows the cheapest enabled size.
    const document = await getProductDocument(deps, actor, draft.id);
    expect(document.enabledSizes.map((enabled) => enabled.sizeMl)).toEqual([15, 50]);
    expect(document.prices[staged.id]).toBe(1_800_000);
    expect(document.readiness.ready).toBe(true);
    expect(await cardPrice()).toBe(1_800_000);

    // 9. Disabling takes the size back out of the form and the "From" price, and keeps the stored price.
    await disableBottleSize(deps, ctx, staged.id);
    expect((await getProductDocument(deps, actor, draft.id)).enabledSizes.map((enabled) => enabled.sizeMl)).toEqual([50]);
    expect(await cardPrice()).toBe(2_500_000);
    expect(Number((await fx.q("SELECT price_toman FROM perfume_size_prices WHERE bottle_size_id = $1", [staged.id]))[0]!.price_toman)).toBe(1_800_000);

    // 10. The audit trail has the whole story.
    const actions = (await fx.q("SELECT action FROM admin_audit_events ORDER BY created_at, id")).map((row) => row.action);
    expect(actions).toEqual([
      "brand.create", "scent-note.create", "occasion.create", "product.create", "product.update", "product.publish",
      "bottle-size.create", "bottle-size.prices", "bottle-size.enable", "bottle-size.disable",
    ]);
  });
});

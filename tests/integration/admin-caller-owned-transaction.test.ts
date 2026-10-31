// @vitest-environment node
import sharp from "sharp";
import { beforeEach, expect, it } from "vitest";
import type { PermissionKey } from "../../shared/constants/permissions";
import * as documents from "../../server/repositories/admin-product-document.repository";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import { createBrandIn } from "../../server/services/admin-brands.service";
import { createProductIn, discardPromotions, publishProductIn } from "../../server/services/admin-products.service";
import { occasionService, scentNoteService } from "../../server/services/admin-taxonomy.service";
import type { AdminActor } from "../../server/services/authorization";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

const BASE = "https://media.test/perfume-public";
const PUBLISH: PermissionKey[] = ["view-products", "publish-products"];

// The transaction-level variants (catalog import prefactor): the caller owns the transaction, each step writes its
// audit event in it, and a later failure takes every step and every event back.
dbSuite("catalog creates and publish in one caller-owned transaction", () => {
  const fx = useCatalogFixtures();
  let userId: string;
  let storage: MemoryStorage;
  const deps = () => ({ db: fx.db, mediaBaseUrl: BASE, storage });
  const ctx = () => ({ actorUserId: userId, correlationId: "req-import" });
  const actor = (): AdminActor => ({ userId, permissions: PUBLISH, isSuper: false, has: (key) => PUBLISH.includes(key) });
  const png = () => sharp({ create: { width: 60, height: 40, channels: 3, background: "teal" } }).png().toBuffer();
  const count = async (sql: string, params: unknown[] = []) => Number((await fx.q(sql, params))[0]!.n);
  const auditCount = (action: string) => count("SELECT count(*)::int AS n FROM admin_audit_events WHERE action = $1", [action]);

  /** One complete perfume for a brand the same transaction created. */
  async function createAndPublish(tx: Parameters<typeof createBrandIn>[0], opts: { failAfter?: boolean } = {}) {
    const size = (await fx.q("SELECT id FROM bottle_sizes WHERE enabled LIMIT 1"))[0]?.id ?? (await fx.size(50, true));
    const upload = (await uploadStagedImage({ db: fx.db, storage }, { userId }, { purpose: "product", body: await png() })).id;
    const brand = await createBrandIn(tx, deps(), ctx(), { nameEn: "Maison Aurel", nameFa: "مزون اورل" });
    const note = await scentNoteService.createIn(tx, deps(), ctx(), { nameEn: "Oud", nameFa: "عود" });
    const occasion = await occasionService.createIn(tx, deps(), ctx(), { nameEn: "Evening", nameFa: "شب" });
    const created = await createProductIn(tx, deps(), ctx(), {
      nameFa: "عود شب",
      nameEn: "Oud Nuit",
      descriptionFa: "توضیح",
      descriptionEn: "About",
      brandId: brand.id,
      noteIds: [note.id],
      occasionIds: [occasion.id],
      gender: "both",
      temperature: "warm",
      detailRows: [],
      prices: { [size]: 1_500_000 },
      images: [{ mediaObjectId: upload, altFa: "ا", altEn: "a" }],
    });
    const { updatedAt } = (await documents.findPerfume(tx, created.id))!;
    const promotions = await publishProductIn(tx, deps(), actor(), ctx(), created.id, { expectedUpdatedAt: updatedAt.toISOString() });
    if (opts.failAfter) throw new Error("a later step failed");
    return { id: created.id, brandId: brand.id, promotions: [...created.promotions, ...promotions] };
  }

  beforeEach(async () => {
    userId = await fx.user();
    storage = new MemoryStorage();
  });

  it("commits the brand, note, occasion, perfume and publish together with every audit event", async () => {
    const done = await fx.db.transaction((tx) => createAndPublish(tx));
    await discardPromotions(deps(), done.promotions);
    expect((await fx.q("SELECT status, brand_id FROM perfumes WHERE id = $1", [done.id]))[0]).toMatchObject({ status: "published", brand_id: done.brandId });
    for (const action of ["brand.create", "scent-note.create", "occasion.create", "product.create", "product.publish"]) expect(await auditCount(action), action).toBe(1);
    const [publish] = await fx.q("SELECT correlation_id FROM admin_audit_events WHERE action = 'product.publish'");
    expect(publish!.correlation_id).toBe("req-import");
  });

  it("takes the perfume, the publish, the brand created on the way and every audit event back when a later step fails", async () => {
    await expect(fx.db.transaction((tx) => createAndPublish(tx, { failAfter: true }))).rejects.toThrow("a later step failed");
    expect(await count("SELECT count(*)::int AS n FROM perfumes")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM brands")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM scent_notes")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM occasions")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM admin_audit_events WHERE entity_type IN ('brand','scent-note','occasion','perfume')")).toBe(0);
  });
});

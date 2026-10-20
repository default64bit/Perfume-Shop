// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { listAdminProducts } from "../../server/services/admin-products.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

const BASE = "https://media.test/perfume-public";

dbSuite("admin products list", () => {
  const fx = useCatalogFixtures();
  let brandId: string;
  const list = (query: Parameters<typeof listAdminProducts>[1] = { page: 1 }) => listAdminProducts({ db: fx.db, mediaBaseUrl: BASE }, query);
  const names = async (query?: Parameters<typeof listAdminProducts>[1]) => (await list(query)).items.map((p) => p.name.en);
  const touch = (id: string, iso: string) => fx.q("UPDATE perfumes SET updated_at = $2 WHERE id = $1", [id, iso]);

  beforeEach(async () => {
    brandId = await fx.brand("House", "خانه");
  });

  it("lists every status, newest-updated first, with the row shape the page needs", async () => {
    const a = await fx.perfume({ brandId, nameEn: "Alpha", nameFa: "آلفا", status: "published", gender: "women" });
    const b = await fx.perfume({ brandId, nameEn: "Beta", nameFa: "بتا", status: "draft", gender: "men", availability: "unavailable" });
    const c = await fx.perfume({ brandId, nameEn: "Gamma", nameFa: "گاما", status: "archived", gender: "both" });
    await touch(a.id, "2026-10-01T00:00:00Z");
    await touch(b.id, "2026-10-03T00:00:00Z");
    await touch(c.id, "2026-10-02T00:00:00Z");
    const result = await list();
    expect(result.items.map((p) => p.name.en)).toEqual(["Beta", "Gamma", "Alpha"]);
    expect(result).toMatchObject({ total: 3, page: 1, pageSize: 20 });
    expect(result.items[0]).toMatchObject({
      id: b.id,
      slug: b.slug,
      name: { fa: "بتا", en: "Beta" },
      brand: { id: brandId, nameEn: "House", nameFa: "خانه" },
      status: "draft",
      availability: "unavailable",
      gender: "men",
      updatedAt: "2026-10-03T00:00:00.000Z",
    });
  });

  it("breaks ties on the update time by id, descending, so paging is stable", async () => {
    const ids: string[] = [];
    for (const name of ["One", "Two", "Three"]) ids.push((await fx.perfume({ brandId, nameEn: name })).id);
    for (const id of ids) await touch(id, "2026-10-01T00:00:00Z");
    const order = (await list()).items.map((p) => p.id);
    expect(order).toEqual([...ids].sort().reverse());
  });

  it("pages by 20 and answers an empty page past the end with the real total", async () => {
    for (let i = 1; i <= 25; i += 1) await fx.perfume({ brandId, nameEn: `P${String(i).padStart(2, "0")}` });
    const first = await list({ page: 1 });
    const second = await list({ page: 2 });
    expect([first.items.length, second.items.length, first.total]).toEqual([20, 5, 25]);
    expect(new Set([...first.items, ...second.items].map((p) => p.id)).size).toBe(25);
    expect(await list({ page: 9 })).toMatchObject({ items: [], total: 25, page: 9 });
  });

  it("filters by status, availability, gender and temperature, one value each, literally", async () => {
    await fx.perfume({ brandId, nameEn: "A", status: "draft", gender: "women", temperature: "cold" });
    await fx.perfume({ brandId, nameEn: "B", status: "published", gender: "both", temperature: "warm", availability: "unavailable" });
    await fx.perfume({ brandId, nameEn: "C", status: "published", gender: "men", temperature: "warm" });
    expect((await names({ page: 1, status: "published" })).sort()).toEqual(["B", "C"]);
    expect(await names({ page: 1, availability: "unavailable" })).toEqual(["B"]);
    // `both` is not folded into women or men: the filter is literal.
    expect(await names({ page: 1, gender: "women" })).toEqual(["A"]);
    expect(await names({ page: 1, gender: "both" })).toEqual(["B"]);
    expect((await names({ page: 1, temperature: "warm" })).sort()).toEqual(["B", "C"]);
    expect(await names({ page: 1, status: "published", gender: "men", temperature: "warm" })).toEqual(["C"]);
  });

  it("filters by brand id, and `none` selects perfumes without a brand", async () => {
    const other = await fx.brand("Other");
    await fx.perfume({ brandId, nameEn: "Mine" });
    await fx.perfume({ brandId: other, nameEn: "Theirs" });
    const orphan = await fx.perfume({ brandId, nameEn: "Orphan", status: "draft" });
    await fx.q("UPDATE perfumes SET brand_id = NULL WHERE id = $1", [orphan.id]);
    expect(await names({ page: 1, brand: other })).toEqual(["Theirs"]);
    expect(await names({ page: 1, brand: "none" })).toEqual(["Orphan"]);
    expect((await list({ page: 1, brand: "none" })).items[0]!.brand).toBeNull();
  });

  describe("search", () => {
    it("matches names, brand names and note labels through the normalized search text", async () => {
      const noteId = await fx.note("Saffron", "زعفران");
      const p = await fx.perfume({ brandId: await fx.brand("Tom Ford", "تام فورد"), nameEn: "Sultan Oud", nameFa: "عود سلطانی", notes: [noteId] });
      await fx.perfume({ brandId, nameEn: "Other", nameFa: "دیگر" });
      // The search text is written by the product writer; here it is set the way that writer does.
      await fx.q("UPDATE perfumes SET search_text = $2 WHERE id = $1", [p.id, "عود سلطانی sultan oud tom ford تام فورد saffron زعفران"]);
      for (const q of ["sultan", "SULTAN OUD", "عود", "tom f", "saffron", "زعفران"]) expect(await names({ page: 1, q }), q).toEqual(["Sultan Oud"]);
      expect(await names({ page: 1, q: "nothing" })).toEqual([]);
    });

    it("normalizes Persian Yeh and Kaf variants and digits", async () => {
      const p = await fx.perfume({ brandId, nameEn: "Kaf", nameFa: "کیمیا" });
      await fx.q("UPDATE perfumes SET search_text = $2 WHERE id = $1", [p.id, "کیمیا kaf"]);
      expect(await names({ page: 1, q: "كيميا" })).toEqual(["Kaf"]); // Arabic Kaf and Yeh
    });

    it("also matches the slug", async () => {
      const p = await fx.perfume({ brandId, nameEn: "No Words Match" });
      await fx.q("UPDATE perfumes SET search_text = '' WHERE id = $1", [p.id]);
      expect(await names({ page: 1, q: p.slug.slice(0, 8) })).toEqual(["No Words Match"]);
    });

    it("treats % and _ literally and combines with the filters", async () => {
      const a = await fx.perfume({ brandId, nameEn: "100% Pure", status: "draft" });
      const b = await fx.perfume({ brandId, nameEn: "Pure Oud", status: "published" });
      await fx.q("UPDATE perfumes SET search_text = $2 WHERE id = $1", [a.id, "100% pure"]);
      await fx.q("UPDATE perfumes SET search_text = $2 WHERE id = $1", [b.id, "pure oud"]);
      expect(await names({ page: 1, q: "%" })).toEqual(["100% Pure"]);
      expect(await names({ page: 1, q: "_" })).toEqual([]);
      expect(await names({ page: 1, q: "pure", status: "published" })).toEqual(["Pure Oud"]);
    });
  });

  describe("primary image", () => {
    it("is null without images, the flagged primary otherwise, and the first by position when none is flagged", async () => {
      const none = await fx.perfume({ brandId, nameEn: "None", image: false });
      const withPrimary = await fx.perfume({ brandId, nameEn: "Primary", image: false });
      const first = await fx.media("images/a.webp", 300, 200);
      const second = await fx.media("images/b.webp", 600, 400);
      await fx.q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,'الف','A',0,false), ($1,$3,'ب','B',1,true)", [withPrimary.id, first, second]);
      const unflagged = await fx.perfume({ brandId, nameEn: "Unflagged", image: false });
      await fx.q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,'الف','A',0,false)", [unflagged.id, first]);

      const byName = Object.fromEntries((await list()).items.map((p) => [p.name.en, p.primaryImage]));
      expect(byName.None).toBeNull();
      expect(byName.Primary).toEqual({ url: `${BASE}/images/b.webp`, width: 600, height: 400, altFa: "ب", altEn: "B" });
      expect(byName.Unflagged).toMatchObject({ url: `${BASE}/images/a.webp` });
      void none;
    });

    it("uses the admin preview URL while the object is still private (a draft's image)", async () => {
      const draft = await fx.perfume({ brandId, nameEn: "Draft", status: "draft", image: false });
      const mediaId = (await fx.q("INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('private','staging/x.webp','image/webp',10,5,5) RETURNING id"))[0]!.id as string;
      await fx.q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,'a','a',0,true)", [draft.id, mediaId]);
      expect((await list()).items[0]!.primaryImage?.url).toBe(`/api/v1/admin/media/${mediaId}/file`);
    });
  });

  it("reports null names and slug for an incomplete draft", async () => {
    const draft = await fx.perfume({ brandId, nameEn: "Temp", status: "draft", image: false });
    await fx.q("UPDATE perfumes SET name_fa = NULL, name_en = NULL, slug = NULL, brand_id = NULL WHERE id = $1", [draft.id]);
    const row = (await list()).items[0]!;
    expect(row).toMatchObject({ id: draft.id, slug: null, name: { fa: null, en: null }, brand: null, primaryImage: null, status: "draft" });
  });
});

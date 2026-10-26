// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { buildSearchSuggestions } from "../../server/services/search-suggestions.service";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("landing search suggestions", () => {
  const fx = useCatalogFixtures();
  let sizeId: string;
  let brandId: string;
  const search = (q: string) => buildSearchSuggestions({ db: fx.db, q, mediaBaseUrl: MEDIA_BASE });
  const make = (extra: Partial<Parameters<typeof fx.perfume>[0]> = {}) => fx.perfume({ brandId, prices: [[sizeId, 150_000]], ...extra });
  const slugs = (r: Awaited<ReturnType<typeof search>>) => r.perfumes.map((p) => p.slug);

  beforeEach(async () => {
    sizeId = await fx.size(50, true);
    brandId = await fx.brand("Maison", "میزون");
  });

  it("returns nothing for an empty catalog and for queries shorter than two characters", async () => {
    expect(await search("rose")).toEqual({ perfumes: [], brands: [], notes: [] });
    await make({ nameEn: "Rose Water", nameFa: "گلاب" });
    expect(await search("r")).toEqual({ perfumes: [], brands: [], notes: [] });
    expect(await search("  ")).toEqual({ perfumes: [], brands: [], notes: [] });
  });

  it("matches Persian and English names, ignoring case, spacing and Yeh/Kaf spelling variants", async () => {
    const p = await make({ nameEn: "Rose Water", nameFa: "گلاب کاج علی" });
    expect(slugs(await search("ROSE  water"))).toEqual([p.slug]);
    expect(slugs(await search("گلاب"))).toEqual([p.slug]);
    expect(slugs(await search("كاج"))).toEqual([p.slug]); // Arabic Kaf
    expect(slugs(await search("علي"))).toEqual([p.slug]); // Arabic Yeh
  });

  it("carries each perfume's localized brand name, falling back to English when there is no Persian alias", async () => {
    const aliasless = await fx.brand("Plain House", null);
    const a = await make({ nameEn: "Alpha" });
    const b = await fx.perfume({ brandId: aliasless, prices: [[sizeId, 1]], nameEn: "Alpha Two" });
    const r = await search("alpha");
    expect(r.perfumes.find((p) => p.slug === a.slug)!.brand).toEqual({ fa: "میزون", en: "Maison" });
    expect(r.perfumes.find((p) => p.slug === b.slug)!.brand).toEqual({ fa: "Plain House", en: "Plain House" });
  });

  it("matches a brand and returns its perfumes plus the brand entry", async () => {
    const other = await fx.brand("Other", "دیگر");
    const mine = await make({ nameEn: "Alpha" });
    await fx.perfume({ brandId: other, prices: [[sizeId, 150_000]], nameEn: "Beta" });
    const r = await search("maison");
    expect(slugs(r)).toEqual([mine.slug]);
    expect(r.brands.map((b) => b.name.en)).toEqual(["Maison"]);
    expect(r.notes).toEqual([]);
  });

  it("matches a scent note and returns its perfumes plus the note entry", async () => {
    const lemon = await fx.note("Lemon", "لیمو");
    const mint = await fx.note("Mint", "نعنا");
    const a = await make({ nameEn: "Alpha", notes: [lemon] });
    await make({ nameEn: "Beta", notes: [mint] });
    const r = await search("lemon");
    expect(slugs(r)).toEqual([a.slug]);
    expect(r.notes.map((n) => n.id)).toEqual([lemon]);
    expect((await search("لیمو")).notes.map((n) => n.id)).toEqual([lemon]);
  });

  it("matches an occasion label and returns its perfumes without an entry", async () => {
    const wedding = await fx.occasion("Wedding", "عروسی");
    const a = await make({ nameEn: "Alpha", occasions: [wedding] });
    await make({ nameEn: "Beta" });
    const r = await search("wedding");
    expect(slugs(r)).toEqual([a.slug]);
    expect(r.brands).toEqual([]);
    expect(r.notes).toEqual([]);
  });

  it("matches category names: women and men include both, cold and warm are exact", async () => {
    const w = await make({ nameEn: "W", gender: "women", temperature: "warm" });
    const m = await make({ nameEn: "M", gender: "men", temperature: "cold" });
    const b = await make({ nameEn: "B", gender: "both", temperature: "cold" });
    expect(slugs(await search("women")).sort()).toEqual([w.slug, b.slug].sort());
    expect(slugs(await search("مردانه")).sort()).toEqual([m.slug, b.slug].sort());
    expect(slugs(await search("cold")).sort()).toEqual([m.slug, b.slug].sort());
    expect(slugs(await search("گرم"))).toEqual([w.slug]);
  });

  it("never returns drafts or archived perfumes, flags unavailable ones, and skips incomplete cards", async () => {
    const live = await make({ nameEn: "Zed Live" });
    await make({ nameEn: "Zed Draft", status: "draft" });
    await make({ nameEn: "Zed Archived", status: "archived" });
    const gone = await make({ nameEn: "Zed Gone", availability: "unavailable" });
    await fx.perfume({ brandId, nameEn: "Zed NoPrice" });
    await make({ nameEn: "Zed NoImage", image: false });
    const r = await search("zed");
    expect(slugs(r).sort()).toEqual([live.slug, gone.slug].sort());
    expect(r.perfumes.find((p) => p.slug === gone.slug)).toMatchObject({ id: gone.id, unavailable: true, fromPriceToman: 150_000 });
  });

  it("returns at most five perfumes, name-prefix matches first, then the newest", async () => {
    const minutes = (m: number) => new Date(Date.now() - m * 60_000);
    const contains = [];
    for (let i = 0; i < 6; i++) contains.push(await make({ nameEn: `Sweet Oud ${i}`, publishedAt: minutes(100 - i) }));
    const prefix = await make({ nameEn: "Oud Royale", publishedAt: minutes(500) });
    const r = await search("oud");
    expect(r.perfumes).toHaveLength(5);
    expect(slugs(r)[0]).toBe(prefix.slug);
    expect(slugs(r).slice(1)).toEqual([5, 4, 3, 2].map((i) => contains[i]!.slug));
  });

  it("limits brand and note entries to three combined and lists only those referenced by a published perfume", async () => {
    const used: string[] = [];
    for (const name of ["Aoud One", "Aoud Two"]) {
      const id = await fx.brand(name, null);
      used.push(id);
      await fx.perfume({ brandId: id, prices: [[sizeId, 1]], nameEn: `p ${name}` });
    }
    const n1 = await fx.note("Aoud Note A", "الف");
    const n2 = await fx.note("Aoud Note B", "ب");
    await make({ nameEn: "x1", notes: [n1] });
    await make({ nameEn: "x2", notes: [n2] });
    await fx.brand("Aoud Unused", null);
    await fx.note("Aoud Unused Note", "ج");
    const r = await search("aoud");
    expect(r.brands.length + r.notes.length).toBe(3);
    const ids = [...r.brands, ...r.notes].map((e) => e.id);
    expect(ids.every((id) => [...used, n1, n2].includes(id))).toBe(true);
  });

  it("treats LIKE wildcards in the query literally", async () => {
    await make({ nameEn: "Plain" });
    expect(slugs(await search("%%"))).toEqual([]);
    expect(slugs(await search("__"))).toEqual([]);
    const odd = await make({ nameEn: "100% Pure" });
    expect(slugs(await search("0% p"))).toEqual([odd.slug]);
  });
});

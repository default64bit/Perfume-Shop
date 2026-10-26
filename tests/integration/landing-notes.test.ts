// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { buildNotesSection } from "../../server/services/landing-notes.service";
import { getCatalogMenu } from "../../server/services/catalog-menu.service";
import { emptyPopularRanking } from "../../server/services/popular-ranking";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("landing notes section", () => {
  const fx = useCatalogFixtures();
  let brandId: string;
  const notes = () => buildNotesSection({ db: fx.db, mediaBaseUrl: MEDIA_BASE });
  const withNote = (noteIds: string[], status: "published" | "draft" | "archived" = "published") =>
    fx.perfume({ brandId, notes: noteIds, status });

  beforeEach(async () => {
    brandId = await fx.brand("House");
  });

  it("is empty in both locales when no published perfume references a note", async () => {
    await fx.note("Unused", "بی‌استفاده");
    expect(await notes()).toEqual({ fa: [], en: [] });
  });

  it("lists only notes referenced by a published perfume (published unavailable counts; drafts and archived do not)", async () => {
    const live = await fx.note("Rose", "رز");
    const unavailableOnly = await fx.note("Oud", "عود");
    const draftOnly = await fx.note("Draft", "پیش‌نویس");
    const archivedOnly = await fx.note("Old", "قدیمی");
    await withNote([live]);
    await fx.perfume({ brandId, notes: [unavailableOnly], availability: "unavailable" });
    await withNote([draftOnly], "draft");
    await withNote([archivedOnly], "archived");
    const { en } = await notes();
    expect(en.map((n) => n.id).sort()).toEqual([live, unavailableOnly].sort());
  });

  it("orders by published-perfume count, then localized name, then id, differently per locale", async () => {
    const apple = await fx.note("Apple", "ز-سیب");
    const zest = await fx.note("Zest", "الف-پوست");
    const popular = await fx.note("Mid", "ب-میانی");
    await withNote([popular]);
    await withNote([popular]);
    await withNote([apple]);
    await withNote([zest]);
    const { en, fa } = await notes();
    expect(en.map((n) => n.name.en)).toEqual(["Mid", "Apple", "Zest"]); // count desc, then English name
    expect(fa.map((n) => n.name.fa)).toEqual(["ب-میانی", "الف-پوست", "ز-سیب"]); // count desc, then Persian name
  });

  it("caps each locale at ten notes", async () => {
    for (let i = 0; i < 12; i++) await withNote([await fx.note(`Note ${String(i).padStart(2, "0")}`, `نت ${i}`)]);
    const { en, fa } = await notes();
    expect(en).toHaveLength(10);
    expect(fa).toHaveLength(10);
  });

  it("carries the admin image when present and omits it otherwise", async () => {
    const withImage = await fx.note("Lemon", "لیمو", true);
    const without = await fx.note("Mint", "نعنا", false);
    await withNote([withImage]);
    await withNote([withImage]);
    await withNote([without]);
    const { en } = await notes();
    expect(en[0]).toMatchObject({ id: withImage, image: { url: `${MEDIA_BASE}/notes/Lemon.webp`, alt: { fa: "alt-fa", en: "alt-en" } } });
    expect(en[1]).not.toHaveProperty("image");
  });

  it("returns exactly the notes the Shop mega menu shows, per locale (one shared selection)", async () => {
    for (let i = 0; i < 6; i++) {
      const id = await fx.note(`Note ${i}`, `نت ${i}`, i % 2 === 0);
      for (let k = 0; k <= i % 3; k++) await withNote([id]);
    }
    const [section, menuEn, menuFa] = await Promise.all([
      notes(),
      getCatalogMenu({ db: fx.db, ranking: emptyPopularRanking, mediaBaseUrl: MEDIA_BASE, locale: "en" }),
      getCatalogMenu({ db: fx.db, ranking: emptyPopularRanking, mediaBaseUrl: MEDIA_BASE, locale: "fa" }),
    ]);
    expect(section.en).toEqual(menuEn.notes);
    expect(section.fa).toEqual(menuFa.notes);
  });
});

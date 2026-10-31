import { describe, expect, it } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import CatalogImportPreview from "~/components/admin/CatalogImportPreview.vue";
import type { ImportPerfumeRecord, ImportPreview, ImportTaxonomyRecord } from "~~/shared/schemas/admin-catalog-import";

const record = (over: Partial<ImportTaxonomyRecord>): ImportTaxonomyRecord => ({ kind: "brand", path: "brands[0]", nameEn: "Maison Aurel", nameFa: "مزون اورل", outcome: "create", image: null, reasons: [], warnings: [], ...over });
const preview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  fingerprint: "a".repeat(64),
  counts: { perfumes: { published: 0, draft: 0, skipped: 0, leftOut: 0 }, brands: { created: 1, reused: 1, leftOut: 1 }, scentNotes: { created: 0, reused: 0, leftOut: 0 }, occasions: { created: 0, reused: 0, leftOut: 0 } },
  toCreate: { total: 1, perfumes: 0, brands: 1, scentNotes: 0, occasions: 0 },
  notices: [],
  brands: [
    record({}),
    record({ path: "brands[1]", nameEn: "Noor Atelier", nameFa: "نور", outcome: "reuse", reasons: [{ code: "name_exists", path: "brands[1]", params: { kind: "brand", name: "Noor Atelier" } }], warnings: [{ code: "existing_not_updated", path: "brands[1].nameFa", params: { attribute: "nameFa" } }] }),
    record({ path: "brands[2]", nameEn: "<b>Zar</b>", nameFa: null, outcome: "left_out", reasons: [{ code: "name_conflict", path: "brands[2].nameFa", params: { kind: "brand", name: "<b>Zar</b>", attribute: "nameFa" } }] }),
  ],
  scentNotes: [],
  occasions: [],
  perfumes: [],
  ...over,
});

const mountIn = async (locale: "en" | "fa", value: ImportPreview = preview()) => {
  // The locale follows the route; a non-admin path keeps the admin guard out of a component test.
  return mountSuspended(CatalogImportPreview, { props: { preview: value }, route: locale === "en" ? "/en" : "/" });
};
describe("the import preview", () => {
  it("shows the saved-nothing line, the outcome tiles with counts, the tabs with counts and New/Existing badges", async () => {
    const wrapper = await mountIn("en");
    expect(wrapper.text()).toContain("Nothing has been saved yet.");
    expect(wrapper.get('[data-testid="import-tile-leftOut"]').text()).toContain("1");
    expect(wrapper.get('[data-testid="import-tab-brands"]').text()).toContain("3");
    expect(wrapper.get('[data-testid="import-row-brands[0]"]').text()).toContain("New");
    expect(wrapper.get('[data-testid="import-row-brands[1]"]').text()).toContain("Existing");
    expect(wrapper.get('[data-testid="import-row-brands[1]"]').text()).toContain("The Persian name in the file is not applied");
  });

  it("lists left-out records apart with the reason in words and the JSON path, and renders file text as plain text", async () => {
    const wrapper = await mountIn("en");
    const apart = wrapper.get('[data-testid="import-not-imported"]');
    expect(apart.text()).toContain("brands[2].nameFa");
    expect(apart.text()).toContain("Two descriptions of this brand give different values for Persian name.");
    expect(apart.text()).toContain("<b>Zar</b>");
    expect(apart.find("b").exists()).toBe(false);
  });

  it("says nothing can be created at zero, and Start over emits", async () => {
    const wrapper = await mountIn("en", preview({ toCreate: { total: 0, perfumes: 0, brands: 0, scentNotes: 0, occasions: 0 } }));
    expect(wrapper.text()).toContain("Nothing can be created from this file.");
    await wrapper.get('[data-testid="import-start-over"]').trigger("click");
    expect(wrapper.emitted("startOver")).toHaveLength(1);
  });

  it("filters: the left-out tile keeps only the not-imported records, another tile empties the lists", async () => {
    const wrapper = await mountIn("en");
    await wrapper.get('[data-testid="import-tile-leftOut"]').trigger("click");
    expect(wrapper.find('[data-testid="import-row-brands[0]"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="import-not-imported"]').exists()).toBe(true);
    await wrapper.get('[data-testid="import-tile-draft"]').trigger("click");
    expect(wrapper.find('[data-testid="import-not-imported"]').exists()).toBe(false);
  });

  it("counts every warning in the Heads-up tab", async () => {
    const wrapper = await mountIn("en");
    expect(wrapper.get('[data-testid="import-tab-headsUp"]').text()).toContain("1");
  });
});

describe("the import preview in Persian", () => {
  it("words reasons in Persian with Persian digits, and keeps the JSON path in Latin script", async () => {
    const wrapper = await mountIn("fa");
    expect(wrapper.get('[data-testid="import-tile-leftOut"]').text()).toContain("۱");
    expect(wrapper.get('[data-testid="import-row-brands[0]"]').text()).toContain("جدید");
    expect(wrapper.get('[data-testid="import-not-imported"]').text()).toContain("brands[2].nameFa");
    expect(wrapper.get('[data-testid="import-not-imported"]').text()).toContain("مقدارهای متفاوتی");
  });
});

describe("the perfumes tab", () => {
  const perfume = (over: Partial<ImportPerfumeRecord>): ImportPerfumeRecord => ({
    path: "perfumes[0]", outcome: "draft", nameEn: "Oud Nuit", nameFa: "عود نویت", slug: "oud-nuit", slugDerived: true, brand: { name: "Fresh", isNew: true }, notes: [], occasions: [],
    gender: "men", temperature: "warm", prices: { "10": 650000 }, lowestPrice: 650000, images: [{ file: "a.jpg", primary: true }], detailRowCount: 2,
    requirements: [
      { key: "names", met: true, params: {} },
      { key: "prices", met: false, params: { missing: [20] } },
      { key: "images", met: false, params: { fields: ["images.0.altFa"] } },
    ],
    reasons: [], warnings: [], ...over,
  });
  const withPerfumes = () =>
    preview({
      counts: { perfumes: { published: 0, draft: 1, skipped: 1, leftOut: 1 }, brands: { created: 0, reused: 0, leftOut: 0 }, scentNotes: { created: 0, reused: 0, leftOut: 0 }, occasions: { created: 0, reused: 0, leftOut: 0 } },
      toCreate: { total: 1, perfumes: 1, brands: 0, scentNotes: 0, occasions: 0 },
      brands: [],
      perfumes: [
        perfume({}),
        perfume({ path: "perfumes[1]", outcome: "skipped", nameEn: "Old", slugDerived: false, slug: "old", reasons: [{ code: "slug_exists", path: "perfumes[1].slug", params: { slug: "old" } }] }),
        perfume({ path: "perfumes[2]", outcome: "left_out", nameEn: "<i>X</i>", reasons: [{ code: "image_file_missing", path: "perfumes[2].images[0].file", params: {} }] }),
      ],
    });

  it("lists perfumes with status, brand, slug, price and the expandable checklist (English)", async () => {
    const wrapper = await mountIn("en", withPerfumes());
    const row = wrapper.get('[data-testid="import-perfume-perfumes[0]"]');
    expect(row.text()).toContain("Oud Nuit");
    expect(row.text()).toContain("from name");
    expect(row.text()).toContain("New brand");
    expect(row.text()).toContain("Draft");
    expect(row.text()).toContain("650,000");
    expect(wrapper.find('[data-testid="import-detail-perfumes[0]"]').exists()).toBe(false);
    await wrapper.get('[data-testid="import-expand-perfumes[0]"]').trigger("click");
    const detail = wrapper.get('[data-testid="import-detail-perfumes[0]"]');
    expect(detail.get('[data-testid="import-req-prices"]').text()).toContain("20 ml");
    expect(detail.get('[data-testid="import-req-images"]').text()).toContain("Persian alt text");
    expect(wrapper.get('[data-testid="import-bar-text"]').text()).toContain("1 perfumes");
    expect(wrapper.get('[data-testid="import-create"]').text()).toContain("Create 1 records");
  });

  it("lists skipped and left-out perfumes apart, as plain text, and renders in Persian", async () => {
    const en = await mountIn("en", withPerfumes());
    const apart = en.get('[data-testid="import-not-imported"]');
    expect(apart.text()).toContain("perfumes[2].images[0].file");
    expect(apart.text()).toContain("<i>X</i>");
    expect(apart.find("i").exists()).toBe(false);
    const fa = await mountIn("fa", withPerfumes());
    expect(fa.get('[data-testid="import-perfume-perfumes[0]"]').text()).toContain("پیش‌نویس");
    expect(fa.get('[data-testid="import-create"]').text()).toContain("ساخت ۱ رکورد");
  });

  it("disables the Create button at zero", async () => {
    const wrapper = await mountIn("en", preview({ toCreate: { total: 0, perfumes: 0, brands: 0, scentNotes: 0, occasions: 0 } }));
    expect(wrapper.get('[data-testid="import-create"]').attributes("disabled")).toBeDefined();
  });
});

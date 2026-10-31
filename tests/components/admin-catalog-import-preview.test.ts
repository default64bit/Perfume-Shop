import { describe, expect, it } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import CatalogImportPreview from "~/components/admin/CatalogImportPreview.vue";
import type { ImportPreview, ImportTaxonomyRecord } from "~~/shared/schemas/admin-catalog-import";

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

import { describe, expect, it } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import CatalogImportResults from "~/components/admin/CatalogImportResults.vue";
import type { ImportResults } from "~~/shared/schemas/admin-catalog-import";

const zero = { created: 0, reused: 0, skipped: 0, leftOut: 0, failed: 0, notAttempted: 0 };
const results = (over: Partial<ImportResults> = {}): ImportResults => ({
  requestId: "req-1234",
  totals: { ...zero, created: 2, reused: 1, leftOut: 1 },
  counts: { perfumes: { ...zero, published: 0, draft: 0 }, brands: { ...zero, created: 1, reused: 1 }, scentNotes: { ...zero, created: 1 }, occasions: { ...zero, leftOut: 1 } },
  entries: [
    { kind: "brand", path: "brands[0]", nameEn: "Maison <b>Aurel</b>", outcome: "created", id: "11111111-1111-4111-8111-111111111111" },
    { kind: "scent-note", path: "scentNotes[0]", nameEn: "Rose", outcome: "created", id: "22222222-2222-4222-8222-222222222222" },
    { kind: "brand", path: "brands[1]", nameEn: "Noor", outcome: "reused" },
  ],
  ...over,
});
const mountIn = (locale: "en" | "fa", value = results()) => mountSuspended(CatalogImportResults, { props: { results: value }, route: locale === "en" ? "/en" : "/" });

describe("the import results", () => {
  it("shows the counts, a row per created record with an Open link, and file text as plain text", async () => {
    const wrapper = await mountIn("en");
    expect(wrapper.get('[data-testid="import-created-list"]').text()).toContain("Maison <b>Aurel</b>");
    expect(wrapper.find("b").exists()).toBe(false);
    expect(wrapper.get('[data-testid="import-result-created"]').text()).toContain("2");
    expect(wrapper.get('[data-testid="import-result-skipped"]').text()).toContain("1");
    expect(wrapper.get('[data-testid="import-result-leftOut"]').text()).toContain("1");
    expect(wrapper.find('[data-testid="import-result-notAttempted"]').exists()).toBe(false);
    const links = wrapper.findAll("a").map((link) => link.attributes("href"));
    expect(links).toContain("/en/admin/brands?q=Maison%20%3Cb%3EAurel%3C%2Fb%3E");
    expect(links).toContain("/en/admin/scent-notes?q=Rose");
  });

  it("shows failed records with their reason and request id, and 'not attempted' only above zero", async () => {
    const wrapper = await mountIn(
      "en",
      results({
        totals: { ...zero, created: 1, failed: 1, notAttempted: 1 },
        entries: [
          { kind: "brand", path: "brands[0]", nameEn: "A", outcome: "failed", reason: { code: "commit_failed", path: "brands[0]", params: { requestId: "req-1234" } } },
          { kind: "brand", path: "brands[1]", nameEn: "B", outcome: "not_attempted", reason: { code: "not_attempted", path: "brands[1]", params: { reason: "deadline" } } },
        ],
      }),
    );
    const problems = wrapper.get('[data-testid="import-result-problems"]');
    expect(problems.text()).toContain("req-1234");
    expect(problems.text()).toContain("could not be saved");
    expect(problems.text()).toContain("ran out of time");
    expect(wrapper.get('[data-testid="import-result-notAttempted"]').text()).toContain("1");
  });

  it("works in Persian with Persian digits, and Import another file emits again", async () => {
    const wrapper = await mountIn("fa");
    expect(wrapper.get('[data-testid="import-result-leftOut"]').text()).toContain("۱");
    expect(wrapper.findAll("a").map((link) => link.attributes("href"))).toContain("/admin/scent-notes?q=Rose");
    await wrapper.get('[data-testid="import-again"]').trigger("click");
    expect(wrapper.emitted("again")).toHaveLength(1);
  });
});

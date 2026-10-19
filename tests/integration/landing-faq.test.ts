// @vitest-environment node
import { expect, it } from "vitest";
import { buildFaqSection } from "../../server/services/landing-faq.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("landing FAQ section", () => {
  const fx = useCatalogFixtures();
  const faqs = () => buildFaqSection({ db: fx.db });

  it("has no entries when the admin has saved none (the section is then omitted)", async () => {
    expect(await faqs()).toEqual({ entries: [] });
  });

  it("returns every saved entry with both locales, in the admin-defined order", async () => {
    const third = await fx.faq(30, "C");
    const first = await fx.faq(10, "A");
    const second = await fx.faq(20, "B");
    const { entries } = await faqs();
    expect(entries.map((e) => e.id)).toEqual([first, second, third]);
    expect(entries[0]).toEqual({
      id: first,
      question: { fa: "پرسش A", en: "Question A" },
      answer: { fa: "پاسخ A", en: "Answer A" },
    });
  });

  it("breaks position ties by id and never limits the list", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 25; i++) ids.push(await fx.faq(1, String(i)));
    const { entries } = await faqs();
    expect(entries).toHaveLength(25);
    expect(entries.map((e) => e.id)).toEqual([...ids].sort());
  });
});

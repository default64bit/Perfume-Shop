// @vitest-environment node
import { expect, it } from "vitest";
import { getPrerequisiteStatus } from "../../server/services/admin-prerequisites.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("admin setup checklist status", () => {
  const fx = useCatalogFixtures();
  const status = async () => (await getPrerequisiteStatus({ db: fx.db }, "products")).items.map((item) => [item.key, item.met]);

  it("reports every Products prerequisite unmet on a fresh catalog, in the declared order", async () => {
    expect(await status()).toEqual([["brand", false], ["scent-note", false], ["occasion", false], ["bottle-size", false]]);
  });

  it("ticks each prerequisite on its own as the records appear", async () => {
    await fx.brand("Dior");
    expect(await status()).toEqual([["brand", true], ["scent-note", false], ["occasion", false], ["bottle-size", false]]);
    await fx.note("Rose", "رز");
    await fx.occasion("Evening", "شب");
    expect(await status()).toEqual([["brand", true], ["scent-note", true], ["occasion", true], ["bottle-size", false]]);
  });

  it("counts only an enabled bottle size: a staged (disabled) one does not satisfy it", async () => {
    await fx.size(30, false);
    expect((await status()).at(-1)).toEqual(["bottle-size", false]);
    await fx.size(50, true);
    expect((await status()).at(-1)).toEqual(["bottle-size", true]);
  });

  it("answers the record it was asked about", async () => {
    expect(await getPrerequisiteStatus({ db: fx.db }, "products")).toMatchObject({ record: "products" });
  });
});

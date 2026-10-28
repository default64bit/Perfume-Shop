// @vitest-environment node
import { expect, it, beforeEach } from "vitest";
import { checkCart } from "../../server/services/catalog-cart-check.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("cart check", () => {
  const fx = useCatalogFixtures();
  let brandId: string;
  let s10: string;
  let s30: string;
  let off: string;
  beforeEach(async () => {
    brandId = await fx.brand("House");
    s10 = await fx.size(10, true);
    s30 = await fx.size(30, true);
    off = await fx.size(100, false);
  });
  const make = (extra: Partial<Parameters<typeof fx.perfume>[0]> = {}) => fx.perfume({ brandId, prices: [[s10, 180_000], [s30, 450_000], [off, 900_000]], ...extra });
  const check = (...lines: [string, number][]) => checkCart(fx.db, lines.map(([perfumeId, sizeMl]) => ({ perfumeId, sizeMl })));

  it("reports ok with the current price", async () => {
    const p = await make();
    expect(await check([p.id, 10], [p.id, 30])).toEqual({
      lines: [
        { perfumeId: p.id, sizeMl: 10, status: "ok", priceToman: 180_000, listPriceToman: 180_000, promotionPercentage: null },
        { perfumeId: p.id, sizeMl: 30, status: "ok", priceToman: 450_000, listPriceToman: 450_000, promotionPercentage: null },
      ],
    });
  });

  it("reports a published unavailable perfume as unavailable, keeping its price", async () => {
    const p = await make({ availability: "unavailable" });
    expect((await check([p.id, 10])).lines[0]).toMatchObject({ status: "unavailable", priceToman: 180_000 });
  });

  it.each(["draft", "archived"] as const)("reports a %s perfume as archived", async (status) => {
    const p = await make({ status });
    expect((await check([p.id, 10])).lines[0]!.status).toBe("archived");
  });

  it("reports an unknown perfume as archived with no price (indistinguishable)", async () => {
    expect((await check(["00000000-0000-7000-8000-000000000000", 10])).lines[0]).toMatchObject({ status: "archived", priceToman: null });
  });

  it("reports a disabled size, and a size the perfume has no price for, as size_disabled", async () => {
    const p = await make();
    expect((await check([p.id, 100])).lines[0]).toMatchObject({ status: "size_disabled", priceToman: 900_000 });
    expect((await check([p.id, 50])).lines[0]).toMatchObject({ status: "size_disabled", priceToman: null });
  });

  it("reflects a price change", async () => {
    const p = await make();
    await fx.q("UPDATE perfume_size_prices SET price_toman = 330000 WHERE perfume_id = $1 AND bottle_size_id = $2", [p.id, s30]);
    expect((await check([p.id, 30])).lines[0]!.priceToman).toBe(330_000);
  });

  it("answers in request order for several perfumes", async () => {
    const [a, b] = [await make(), await make({ status: "archived" })];
    expect((await check([b.id, 10], [a.id, 10])).lines.map((l) => l.status)).toEqual(["archived", "ok"]);
  });
});

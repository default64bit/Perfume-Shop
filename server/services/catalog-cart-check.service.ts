import type { Db } from "../database/types";
import type { CartCheckResult } from "../../shared/schemas/cart-check";
import * as repository from "../repositories/catalog-cart-check.repository";

/**
 * The current state of cart lines (shop-page spec "Cart availability check"). Public catalog data
 * only: a perfume that is not published (draft, archived or unknown) is `archived` without telling
 * which; a published unavailable one is `unavailable`; a size that is disabled or has no price for
 * the perfume is `size_disabled`; otherwise `ok`. The price is the current one, or null if none.
 * Precedence: archived, unavailable, size_disabled. Nothing here is stock.
 */
export async function checkCart(db: Db, lines: { perfumeId: string; sizeMl: number }[]): Promise<CartCheckResult> {
  const ids = [...new Set(lines.map((line) => line.perfumeId))];
  const [states, prices] = await Promise.all([repository.perfumeStates(db, ids), repository.sizePrices(db, ids)]);
  const stateOf = new Map(states.map((state) => [state.id, state]));
  const priceOf = new Map(prices.map((price) => [`${price.perfumeId}:${price.sizeMl}`, price]));
  return {
    lines: lines.map(({ perfumeId, sizeMl }) => {
      const state = stateOf.get(perfumeId);
      const price = priceOf.get(`${perfumeId}:${sizeMl}`);
      const status = !state || state.status !== "published" ? "archived" : state.availability === "unavailable" ? "unavailable" : !price || !price.enabled ? "size_disabled" : "ok";
      return { perfumeId, sizeMl, status, priceToman: price ? Number(price.priceToman) : null };
    }),
  };
}

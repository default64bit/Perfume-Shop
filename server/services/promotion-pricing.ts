import { sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { unitPriceOf } from "../../shared/utils/promotion-price";
import * as repository from "../repositories/promotions.repository";

export interface PromotionWinner {
  id: string;
  percentage: number;
}

export interface PricedAmount {
  listToman: number;
  unitToman: number;
  promotion: PromotionWinner | null;
}

/** The same markdown as `unitPriceOf`, for a query that has to price inside SQL. */
export function unitPriceSql(list: SQL, percentage: SQL): SQL {
  return sql`(${list} - floor(${list} * ${percentage} / 100))`;
}

/** The winning all-products Promotion at `now`, or null. Does not read the clock and caches nothing. */
export async function winningPromotion(db: Executor, now: Date): Promise<PromotionWinner | null> {
  return repository.winningAllProductsPromotion(db, now);
}

/** List price, the price the shopper pays, and the winner. No winner leaves the list price unchanged. */
export function priceOf(listToman: number, winner: PromotionWinner | null): PricedAmount {
  if (!winner) return { listToman, unitToman: listToman, promotion: null };
  return { listToman, unitToman: unitPriceOf(listToman, winner.percentage), promotion: { id: winner.id, percentage: winner.percentage } };
}

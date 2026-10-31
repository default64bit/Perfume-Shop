import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { unitPriceOf } from "../../shared/utils/promotion-price";
import type { Executor } from "../database/types";
import { perfumeOccasions, perfumeScentNotes, perfumes, promotionTargets, promotions } from "../database/schema";

export interface PromotionWinner {
  id: string;
  percentage: number;
}

/** A winner with both titles, for the surfaces that snapshot it (checkout and orders keep the titles as they were). */
export interface TitledPromotionWinner extends PromotionWinner {
  titleFa: string;
  titleEn: string;
}

export interface PricedAmount<W extends PromotionWinner = PromotionWinner> {
  listToman: number;
  unitToman: number;
  promotion: W | null;
}

/** Columns of the perfume a Promotion is matched against. Callers pass the outer query's columns. */
export interface PerfumeMatchColumns {
  id: SQL;
  brandId: SQL;
  gender: SQL;
  temperature: SQL;
}

/** The same markdown as `unitPriceOf`, for a query that has to price inside SQL. */
export function unitPriceSql(list: SQL, percentage: SQL): SQL {
  return sql`(${list} - floor(${list} * ${percentage} / 100))`;
}

/**
 * True when this Promotion's one target kind covers the perfume. Women includes unisex (`both`),
 * Men includes unisex, and Unisex is `both` only. An archived perfume is never passed in by a
 * shopper query, so targeting one matches no shopper-facing price.
 */
export function promotionMatchesPerfume(perfume: PerfumeMatchColumns): SQL {
  return sql`(
    ${promotions.targetKind} = 'all'
    OR EXISTS (
      SELECT 1 FROM ${promotionTargets}
      WHERE ${promotionTargets.promotionId} = ${promotions.id}
        AND ${promotionTargets.targetKind} = ${promotions.targetKind}
        AND (
          (${promotions.targetKind} = 'perfume' AND ${promotionTargets.perfumeId} = ${perfume.id})
          OR (${promotions.targetKind} = 'brand' AND ${promotionTargets.brandId} = ${perfume.brandId})
          OR (${promotions.targetKind} = 'note' AND EXISTS (
            SELECT 1 FROM ${perfumeScentNotes}
            WHERE ${perfumeScentNotes.perfumeId} = ${perfume.id} AND ${perfumeScentNotes.scentNoteId} = ${promotionTargets.scentNoteId}
          ))
          OR (${promotions.targetKind} = 'occasion' AND EXISTS (
            SELECT 1 FROM ${perfumeOccasions}
            WHERE ${perfumeOccasions.perfumeId} = ${perfume.id} AND ${perfumeOccasions.occasionId} = ${promotionTargets.occasionId}
          ))
          OR (${promotions.targetKind} = 'gender' AND (
            (${promotionTargets.gender} = 'women' AND ${perfume.gender} IN ('women', 'both'))
            OR (${promotionTargets.gender} = 'men' AND ${perfume.gender} IN ('men', 'both'))
            OR (${promotionTargets.gender} = 'both' AND ${perfume.gender} = 'both')
          ))
          OR (${promotions.targetKind} = 'temperature' AND ${promotionTargets.temperature} = ${perfume.temperature})
        )
    )
  )`;
}

function activeAt(at: Date): SQL {
  const instant = sql`${at.toISOString()}::timestamptz`;
  return sql`${promotions.enabled} AND ${promotions.startsAt} <= ${instant} AND ${promotions.endsAt} > ${instant}`;
}

/** The winning percentage for the outer perfume row at `at`, or null. Highest percentage, then soonest end, then lowest id. */
export function winningPercentageSql(perfume: PerfumeMatchColumns, at: Date): SQL {
  return sql`(
    SELECT ${promotions.percentage}
    FROM ${promotions}
    WHERE ${activeAt(at)} AND ${promotionMatchesPerfume(perfume)}
    ORDER BY ${promotions.percentage} DESC, ${promotions.endsAt} ASC, ${promotions.id} ASC
    LIMIT 1
  )`;
}

const perfumeColumns = (): PerfumeMatchColumns => ({
  id: sql`${perfumes.id}`,
  brandId: sql`${perfumes.brandId}`,
  gender: sql`${perfumes.gender}`,
  temperature: sql`${perfumes.temperature}`,
});

/** The winning Promotion for one perfume at `at`. Does not read the clock and caches nothing. */
export async function winningPromotionForPerfume(db: Executor, perfumeId: string, at: Date): Promise<PromotionWinner | null> {
  const [row] = await db
    .select({ id: promotions.id, percentage: promotions.percentage })
    .from(promotions)
    .innerJoin(perfumes, eq(perfumes.id, perfumeId))
    .where(and(activeAt(at), promotionMatchesPerfume(perfumeColumns())))
    .orderBy(desc(promotions.percentage), asc(promotions.endsAt), asc(promotions.id))
    .limit(1);
  return row ?? null;
}

/** The winner of each given perfume, for card surfaces that price a known set. */
export async function winnersForPerfumes(db: Executor, perfumeIds: string[], at: Date): Promise<Map<string, TitledPromotionWinner>> {
  const winners = new Map<string, TitledPromotionWinner>();
  if (perfumeIds.length === 0) return winners;
  const instant = sql`${at.toISOString()}::timestamptz`;
  const result = await db.execute<{ perfume_id: string; promotion_id: string; percentage: number; title_fa: string; title_en: string }>(sql`
    SELECT DISTINCT ON (${perfumes.id})
      ${perfumes.id} AS perfume_id,
      ${promotions.id} AS promotion_id,
      ${promotions.percentage} AS percentage,
      ${promotions.titleFa} AS title_fa,
      ${promotions.titleEn} AS title_en
    FROM ${perfumes}
    INNER JOIN ${promotions}
      ON ${promotions.enabled}
      AND ${promotions.startsAt} <= ${instant}
      AND ${promotions.endsAt} > ${instant}
      AND ${promotionMatchesPerfume(perfumeColumns())}
    WHERE ${inArray(perfumes.id, perfumeIds)}
    ORDER BY ${perfumes.id} ASC, ${promotions.percentage} DESC, ${promotions.endsAt} ASC, ${promotions.id} ASC
  `);
  const rows = "rows" in result ? result.rows : result;
  for (const row of rows) winners.set(row.perfume_id, { id: row.promotion_id, percentage: Number(row.percentage), titleFa: row.title_fa, titleEn: row.title_en });
  return winners;
}

/** List price, the price the shopper pays, and the winner. No winner leaves the list price unchanged. */
export function priceOf<W extends PromotionWinner = PromotionWinner>(listToman: number, winner: W | null): PricedAmount<W> {
  if (!winner) return { listToman, unitToman: listToman, promotion: null };
  return { listToman, unitToman: unitPriceOf(listToman, winner.percentage), promotion: winner };
}

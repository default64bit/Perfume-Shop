import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The Products report (`.specs/admin-analytics/spec.md` "Catalog"). Bottles sold are the quantities of orders paid in the
// window minus the quantities of paid orders cancelled in it. Names are the perfume's current names.

type Window = { from: Date; to: Date };
const DAY = sql.raw(`'Asia/Tehran'`);

/** Net bottle lines of a window: +quantity on the paid day, -quantity on the day a paid order was first cancelled. */
const netLines = (window: Window, perfumeId?: string) => sql`(
  SELECT i.perfume_id, i.quantity AS q, (o.paid_at AT TIME ZONE ${DAY})::date::text AS day
  FROM orders o JOIN order_items i ON i.order_id = o.id
  WHERE o.paid_at >= ${window.from.toISOString()}::timestamptz AND o.paid_at < ${window.to.toISOString()}::timestamptz${perfumeId ? sql` AND i.perfume_id = ${perfumeId}::uuid` : sql``}
  UNION ALL
  SELECT i.perfume_id, -i.quantity, (c.cancelled_at AT TIME ZONE ${DAY})::date::text
  FROM (
    SELECT h.order_id, min(h.created_at) AS cancelled_at FROM order_state_history h
    WHERE h.to_state = 'cancelled' AND h.created_at >= ${window.from.toISOString()}::timestamptz AND h.created_at < ${window.to.toISOString()}::timestamptz
    GROUP BY h.order_id
  ) c
  JOIN orders o ON o.id = c.order_id AND o.paid_at IS NOT NULL
  JOIN order_items i ON i.order_id = o.id${perfumeId ? sql` AND i.perfume_id = ${perfumeId}::uuid` : sql``}
) lines`;

/** Bottles sold and perfumes sold (distinct perfumes with more than 0 bottles left). */
export async function bottleTotals(db: Executor, window: Window, perfumeId?: string): Promise<{ bottles: number; perfumes: number }> {
  const result = await db.execute<{ bottles: string; perfumes: string }>(sql`
    SELECT coalesce(sum(b), 0)::bigint AS bottles, (count(*) FILTER (WHERE b > 0))::bigint AS perfumes
    FROM (SELECT perfume_id, sum(q) AS b FROM ${netLines(window, perfumeId)} GROUP BY perfume_id) m
  `);
  return { bottles: Number(result.rows[0]!.bottles), perfumes: Number(result.rows[0]!.perfumes) };
}

/** Bottles sold per Tehran day; days with none are absent. */
export async function bottlesByDay(db: Executor, window: Window, perfumeId?: string): Promise<{ day: string; bottles: number }[]> {
  const result = await db.execute<{ day: string; bottles: string }>(sql`SELECT day, sum(q)::bigint AS bottles FROM ${netLines(window, perfumeId)} GROUP BY day ORDER BY day`);
  return result.rows.map((row) => ({ day: row.day, bottles: Number(row.bottles) }));
}

/** The perfumes with the most current favorites (ties: the id). */
export async function mostFavorited(db: Executor, limit: number): Promise<{ perfumeId: string; nameFa: string | null; nameEn: string | null; archived: boolean; favorites: number }[]> {
  const result = await db.execute<{ id: string; name_fa: string | null; name_en: string | null; status: string; n: string }>(sql`
    SELECT p.id, p.name_fa, p.name_en, p.status, count(*) AS n
    FROM favorites f JOIN perfumes p ON p.id = f.perfume_id
    GROUP BY p.id ORDER BY count(*) DESC, p.id LIMIT ${limit}
  `);
  return result.rows.map((row) => ({ perfumeId: row.id, nameFa: row.name_fa, nameEn: row.name_en, archived: row.status === "archived", favorites: Number(row.n) }));
}

/** Perfumes by status now; `unavailable` counts the published perfumes switched to unavailable. */
export async function perfumeCounts(db: Executor): Promise<{ published: number; draft: number; archived: number; unavailable: number }> {
  const result = await db.execute<{ published: string; draft: string; archived: string; unavailable: string }>(sql`
    SELECT
      count(*) FILTER (WHERE status = 'published') AS published,
      count(*) FILTER (WHERE status = 'draft') AS draft,
      count(*) FILTER (WHERE status = 'archived') AS archived,
      count(*) FILTER (WHERE status = 'published' AND availability = 'unavailable') AS unavailable
    FROM perfumes
  `);
  const row = result.rows[0]!;
  return { published: Number(row.published), draft: Number(row.draft), archived: Number(row.archived), unavailable: Number(row.unavailable) };
}

/**
 * Published perfumes with no bottle in an order paid in the 90 days before `now`, leaving out perfumes first published less
 * than 90 days ago. `total` counts all of them; `perfumes` lists the first `limit`, longest published first.
 */
export async function perfumesWithNoSales(db: Executor, now: Date, limit: number): Promise<{ total: number; perfumes: { perfumeId: string; nameFa: string | null; nameEn: string | null; unavailable: boolean }[] }> {
  const at = now.toISOString();
  const result = await db.execute<{ id: string; name_fa: string | null; name_en: string | null; availability: string; total: string }>(sql`
    SELECT p.id, p.name_fa, p.name_en, p.availability, count(*) OVER () AS total
    FROM perfumes p
    WHERE p.status = 'published' AND p.published_at <= ${at}::timestamptz - interval '90 days'
      AND NOT EXISTS (
        SELECT 1 FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE i.perfume_id = p.id AND o.paid_at >= ${at}::timestamptz - interval '90 days' AND o.paid_at <= ${at}::timestamptz
      )
    ORDER BY p.published_at, p.id
    LIMIT ${limit}
  `);
  return {
    total: result.rows[0] ? Number(result.rows[0].total) : 0,
    perfumes: result.rows.map((row) => ({ perfumeId: row.id, nameFa: row.name_fa, nameEn: row.name_en, unavailable: row.availability === "unavailable" })),
  };
}

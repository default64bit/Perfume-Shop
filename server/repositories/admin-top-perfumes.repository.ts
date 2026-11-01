import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// Top perfumes (`.specs/admin-analytics/spec.md` "Catalog"): Bottles sold per perfume are the quantities of orders
// paid in the window minus the quantities of paid orders cancelled in it, with the same netting for the Toman of
// the lines. Names are the perfume's current names; archived perfumes are marked.

export interface TopPerfume {
  perfumeId: string;
  slug: string | null;
  nameFa: string | null;
  nameEn: string | null;
  archived: boolean;
  bottles: number;
  netSalesToman: number;
}

/** The `limit` perfumes with the most bottles sold in `[from, to)`: highest first, then more Toman, then the id for a stable order. Perfumes with no bottle left are left out. */
export async function topPerfumes(db: Executor, window: { from: Date; to: Date }, limit: number): Promise<TopPerfume[]> {
  const from = window.from.toISOString();
  const to = window.to.toISOString();
  const result = await db.execute<{ perfume_id: string; slug: string | null; name_fa: string | null; name_en: string | null; status: string; bottles: string; net_sales: string }>(sql`
    SELECT p.id AS perfume_id, p.slug, p.name_fa, p.name_en, p.status, m.bottles::bigint AS bottles, m.net_sales::bigint AS net_sales
    FROM (
      SELECT perfume_id, sum(bottles) AS bottles, sum(sales) AS net_sales
      FROM (
        SELECT i.perfume_id, i.quantity AS bottles, i.line_subtotal_toman AS sales
        FROM orders o
        JOIN order_items i ON i.order_id = o.id
        WHERE o.paid_at >= ${from}::timestamptz AND o.paid_at < ${to}::timestamptz
        UNION ALL
        SELECT i.perfume_id, -i.quantity, -i.line_subtotal_toman
        FROM (
          SELECT h.order_id
          FROM order_state_history h
          WHERE h.to_state = 'cancelled' AND h.created_at >= ${from}::timestamptz AND h.created_at < ${to}::timestamptz
          GROUP BY h.order_id
        ) c
        JOIN orders o ON o.id = c.order_id AND o.paid_at IS NOT NULL
        JOIN order_items i ON i.order_id = o.id
      ) lines
      GROUP BY perfume_id
      HAVING sum(bottles) > 0
    ) m
    JOIN perfumes p ON p.id = m.perfume_id
    ORDER BY m.bottles DESC, m.net_sales DESC, p.id
    LIMIT ${limit}
  `);
  return result.rows.map((row) => ({
    perfumeId: row.perfume_id,
    slug: row.slug,
    nameFa: row.name_fa,
    nameEn: row.name_en,
    archived: row.status === "archived",
    bottles: Number(row.bottles),
    netSalesToman: Number(row.net_sales),
  }));
}

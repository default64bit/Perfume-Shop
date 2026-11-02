import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// Customers and accounts (`.specs/admin-analytics/spec.md` "Customers"). Buyers are users with an order paid in the
// window; a new customer's first-ever paid order falls in it, a returning one had an earlier paid order.

export interface CustomerFigures {
  newCustomers: number;
  returningBuyers: number;
  /** Everyone who paid an order in the window. */
  buyers: number;
}

export async function customerFigures(db: Executor, window: { from: Date; to: Date }): Promise<CustomerFigures> {
  const from = window.from.toISOString();
  const to = window.to.toISOString();
  const result = await db.execute<{ new_customers: string; returning_buyers: string; buyers: string }>(sql`
    SELECT
      count(*) FILTER (WHERE first_paid >= ${from}::timestamptz) AS new_customers,
      count(*) FILTER (WHERE first_paid < ${from}::timestamptz) AS returning_buyers,
      count(*) AS buyers
    FROM (
      SELECT user_id, min(paid_at) AS first_paid, bool_or(paid_at >= ${from}::timestamptz) AS in_window
      FROM orders
      WHERE paid_at IS NOT NULL AND paid_at < ${to}::timestamptz
      GROUP BY user_id
    ) buyers
    WHERE in_window
  `);
  const row = result.rows[0]!;
  return { newCustomers: Number(row.new_customers), returningBuyers: Number(row.returning_buyers), buyers: Number(row.buyers) };
}

/** Accounts created in `[from, to)`, admins and admin-created accounts included. */
export async function countAccountsCreated(db: Executor, window: { from: Date; to: Date }): Promise<number> {
  const result = await db.execute<{ n: string }>(sql`
    SELECT count(*) AS n FROM users WHERE created_at >= ${window.from.toISOString()}::timestamptz AND created_at < ${window.to.toISOString()}::timestamptz
  `);
  return Number(result.rows[0]!.n);
}

/** Every account now. */
export async function countAccounts(db: Executor): Promise<number> {
  const result = await db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM users`);
  return Number(result.rows[0]!.n);
}

/** Accounts created per Tehran day in `[from, to)`; days with none are absent. */
export async function accountsCreatedByDay(db: Executor, window: { from: Date; to: Date }): Promise<{ day: string; count: number }[]> {
  const result = await db.execute<{ day: string; n: string }>(sql`
    SELECT (created_at AT TIME ZONE 'Asia/Tehran')::date::text AS day, count(*) AS n
    FROM users
    WHERE created_at >= ${window.from.toISOString()}::timestamptz AND created_at < ${window.to.toISOString()}::timestamptz
    GROUP BY 1 ORDER BY 1
  `);
  return result.rows.map((row) => ({ day: row.day, count: Number(row.n) }));
}

/** Accounts now: all, disabled, and admins (an account holding at least one role). */
export async function accountTotals(db: Executor): Promise<{ all: number; disabled: number; admins: number }> {
  const result = await db.execute<{ all: string; disabled: string; admins: string }>(sql`
    SELECT count(*) AS all, count(*) FILTER (WHERE status = 'disabled') AS disabled, (SELECT count(DISTINCT user_id) FROM user_roles) AS admins FROM users
  `);
  const row = result.rows[0]!;
  return { all: Number(row.all), disabled: Number(row.disabled), admins: Number(row.admins) };
}

/** Customers whose first-ever paid order was paid in `[from, to)`, per Tehran day; days with none are absent. */
export async function newCustomersByDay(db: Executor, window: { from: Date; to: Date }): Promise<{ day: string; count: number }[]> {
  const result = await db.execute<{ day: string; n: string }>(sql`
    SELECT (first_paid AT TIME ZONE 'Asia/Tehran')::date::text AS day, count(*) AS n
    FROM (SELECT user_id, min(paid_at) AS first_paid FROM orders WHERE paid_at IS NOT NULL AND paid_at < ${window.to.toISOString()}::timestamptz GROUP BY user_id) buyers
    WHERE first_paid >= ${window.from.toISOString()}::timestamptz
    GROUP BY 1 ORDER BY 1
  `);
  return result.rows.map((row) => ({ day: row.day, count: Number(row.n) }));
}

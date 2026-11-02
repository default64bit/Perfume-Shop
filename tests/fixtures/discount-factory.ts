import { createWalletFactory } from "./wallet-factory";
import type { Query } from "./review-factory";

export interface DiscountOptions {
  /** Unique per factory when omitted. */
  code?: string;
  percentage?: number;
  startsAt?: Date;
  endsAt?: Date;
  enabled?: boolean;
  minSubtotalToman?: number | null;
  maxRedemptions?: number | null;
  createdBy?: string | null;
  createdAt?: Date;
}

/**
 * Discount-code test data (admin-discounts and discounts specs). Checkout does not exist yet, so
 * usage is built the way it will be: a reservation row on an order, with the code's `used_count`
 * moved by the same step for a reserved or consumed one (a released one frees its slot).
 */
export function createDiscountFactory(q: Query) {
  let codes = 0;
  const orders = createWalletFactory(q);

  /** A code valid for the next 30 days, 10% off, unlimited, with no minimum, unless told otherwise. */
  async function discount(options: DiscountOptions = {}) {
    codes += 1;
    const code = options.code ?? `FACTORY${codes}`;
    const now = Date.now();
    const rows = await q(
      `INSERT INTO discount_codes (code, percentage, starts_at, ends_at, enabled, min_subtotal_toman, max_redemptions, created_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [
        code,
        options.percentage ?? 10,
        options.startsAt ?? new Date(now - 60_000),
        options.endsAt ?? new Date(now + 30 * 86_400_000),
        options.enabled ?? true,
        options.minSubtotalToman ?? null,
        options.maxRedemptions ?? null,
        options.createdBy ?? null,
        options.createdAt ?? new Date(),
      ],
    );
    return { id: rows[0]!.id as string, code };
  }

  /** One reservation of a code by a user on a new pending order; `status` defaults to `reserved`. */
  async function reservation(options: { discountCodeId: string; userId: string; status?: "reserved" | "consumed" | "released" }) {
    const status = options.status ?? "reserved";
    const { id: orderId } = await orders.order(options.userId);
    const rows = await q(
      "INSERT INTO discount_reservations (discount_code_id, user_id, order_id, status, resolved_at) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [options.discountCodeId, options.userId, orderId, status, status === "reserved" ? null : new Date()],
    );
    if (status !== "released") await q("UPDATE discount_codes SET used_count = used_count + 1 WHERE id = $1", [options.discountCodeId]);
    return { id: rows[0]!.id as string, orderId };
  }

  return { discount, reservation };
}
